/* 玩家运动：按 26.4 的 LivingEntity / Entity / LocalPlayer 逐条移植的纯函数版本。
 * 覆盖「空气」与「水/岩浆」两支：走路/疾跑/潜行/跳/游泳。飞行、爬梯、载具不在范围内。
 *
 * 出处（都是本仓库 client.jar 反编译出来的方法体）：
 *   LocalPlayer.modifyInput              输入先 ×0.98，潜行再 ×SNEAKING_SPEED(0.3)，
 *                                        最后 modifyInputSpeedForSquareMovement 把方形输入压到单位圆
 *   LivingEntity.travelInAir             贴地摩擦取脚下方块 friction（默认 0.6），空中取 1.0；
 *                                        水平阻力 = blockFriction * 0.91，竖直阻力 = 0.98；重力 0.08
 *   LivingEntity.getFrictionInfluencedSpeed  onGround ? (f > 0.6 ? speed*0.216/f³ : speed) : flyingSpeed
 *   Entity.getInputVector                按 yaw 把输入旋到世界坐标，长度 >1 才归一
 *   LivingEntity.jumpFromGround          vel.y = max(jumpPower, vel.y)，疾跑时再加 0.2 的水平冲量
 *   Entity.move                          轴序 Y→X→Z，水平被挡且贴地时按 maxUpStep(0.6) 尝试上台阶
 *   LivingEntity.travelInWater           输入 0.02、水平阻力 0.8（疾跑 0.9）、竖直 0.8，
 *                                        再每 tick 减 gravity/16；jumpInLiquid +0.04 上浮、
 *                                        goDownInWater -0.04 下潜、jumpOutOfFluid 给 0.3 翻出水面
 *   LivingEntity.travelInLava            同上但 drag 0.5，浅岩浆 x/z×0.5、y×0.8，再减 gravity/4
 *   Entity.updateSwimming                疾跑 + 眼睛泡在流体里 → Pose.SWIMMING（眼高 0.4）
 *
 * 近似（明写在这，不假装是原版）：方块一律当满方块（没有台阶/栅栏/半砖形状），
 * 不处理实体碰撞、蛛网、气泡柱、冰面滑度表之外的特殊摩擦。
 */
//    GitHub@StarsailsClover

export const PHYS = {
  gravity: 0.08,          // Attributes.GRAVITY
  walkSpeed: 0.1,         // Player: Attributes.MOVEMENT_SPEED
  sprintMul: 1.3,         // SPEED_MODIFIER_SPRINTING: +30% ADD_MULTIPLIED_TOTAL
  sneakMul: 0.3,          // Attributes.SNEAKING_SPEED
  jumpPower: 0.42,        // LivingEntity.BASE_JUMP_POWER
  sprintJumpBoost: 0.2,   // jumpFromGround: 疾跑跳的水平冲量
  inputScale: 0.98,       // LocalPlayer.modifyInput
  airDrag: 0.91,          // travelInAir 的水平阻力系数
  verticalDrag: 0.98,     // travelInAir 的竖直阻力系数
  defaultFriction: 0.6,   // Block.getFriction 默认值
  stepHeight: 0.6,        // Attributes.STEP_HEIGHT 默认值
  width: 0.6,             // EntityDimensions 站立 0.6×1.8
  height: 1.8,
  sneakHeight: 1.5,
  eye: 1.62,
  sneakEye: 1.27,
  swimEye: 0.4,           // Pose.SWIMMING 的 EntityDimensions eye height
  waterDrag: 0.8,         // Fluids.WATER.getDrag()
  lavaDrag: 0.5,          // Fluids.LAVA.getDrag()
  fluidSpeed: 0.02,       // travelInWater / travelInLava 的 moveRelative 系数
  jumpInLiquid: 0.04,     // LivingEntity.jumpInLiquid
  downInWater: 0.04,      // LivingEntity.goDownInWater
  fluidJumpThreshold: 0.4,// Entity.getFluidJumpThreshold
};

/* LocalPlayer.distanceToUnitSquare + modifyInputSpeedForSquareMovement */
export function squareInput(x, z) {
  const len = Math.hypot(x, z);
  if (len <= 0) return [x, z];
  const dx = x / len, dz = z / len;
  const ax = Math.abs(dx), az = Math.abs(dz);
  const tan = az > ax ? ax / az : az / ax;
  const d = Math.sqrt(1 + tan * tan);
  const m = Math.min(len * d, 1);
  return [dx * m, dz * m];
}

/* Entity.getInputVector */
export function inputVector(x, z, speed, yawDeg) {
  const lenSq = x * x + z * z;
  if (lenSq < 1e-7) return [0, 0];
  const len = Math.sqrt(lenSq);
  const s = len > 1 ? speed / len : speed;
  const mx = x * s, mz = z * s;
  const r = (yawDeg * Math.PI) / 180;
  const sin = Math.sin(r), cos = Math.cos(r);
  return [mx * cos - mz * sin, mz * cos + mx * sin];
}

/* LivingEntity.getFrictionInfluencedSpeed */
export function frictionInfluencedSpeed(onGround, blockFriction, walkSpeed, flyingSpeed = 0.02) {
  if (onGround) return blockFriction > 0.6 ? walkSpeed * (0.21600002 / (blockFriction ** 3)) : walkSpeed;
  return flyingSpeed;
}

/* 玩家 AABB：脚在 pos，宽度居中 */
export function aabbOf(pos, sneaking) {
  const w = PHYS.width / 2, h = sneaking ? PHYS.sneakHeight : PHYS.height;
  return [pos[0] - w, pos[1], pos[2] - w, pos[0] + w, pos[1] + h, pos[2] + w];
}

const EPS = 1e-7;

/* 单轴扫掠：把 [p, p+d] 这段沿 axis 推到第一个实心格之前。返回可用位移。
 * 与 Entity.collide 的做法一致：先把 AABB 按该轴压扁到目标位置，再逐格判实心。 */
function sweepBox(box, axis, delta, solid) {
  if (delta === 0) return 0;
  const b = box.slice();
  b[axis] += delta;                     // 平移后的盒子
  const lo = [0, 1, 2].map((i) => Math.floor(b[i]) - (i === 0 ? 1 : 0));
  const hi = [0, 1, 2].map((i) => Math.ceil(b[i + 3]) + 1);
  let best = delta;
  for (let x = lo[0]; x <= hi[0]; x++) {
    for (let y = Math.max(lo[1], -64); y <= Math.min(hi[1], 320); y++) {
      for (let z = lo[2]; z <= hi[2]; z++) {
        if (!solid(x, y, z)) continue;
        const c = [x, y, z, x + 1, y + 1, z + 1];
        /* 只在该格与「扫掠柱体」在另外两轴上有重叠时才算阻挡 */
        const other = [0, 1, 2].filter((i) => i !== axis);
        const overlap = other.every((i) => box[i + 3] > c[i] + EPS && box[i] < c[i + 3] - EPS);
        if (!overlap) continue;
        if (delta > 0 && b[axis] > c[axis] && box[axis + 3] <= c[axis] + EPS) best = Math.min(best, c[axis] - box[axis + 3]);
        if (delta < 0 && b[axis] < c[axis + 3] && box[axis] >= c[axis + 3] - EPS) best = Math.max(best, c[axis + 3] - box[axis]);
      }
    }
  }
  return best;
}

/* 盒子是否与实心格相交（潜行防走落用，对应 Entity.noCollision 的否定） */
function intersectsSolid(box, solid) {
  for (let x = Math.floor(box[0]); x <= Math.floor(box[3] - EPS); x++) {
    for (let y = Math.max(-64, Math.floor(box[1])); y <= Math.min(320, Math.floor(box[4] - EPS)); y++) {
      for (let z = Math.floor(box[2]); z <= Math.floor(box[5] - EPS); z++) {
        if (solid(x, y, z)) return true;
      }
    }
  }
  return false;
}

export class PlayerBody {
  constructor({ pos = [0, 64, 0], yaw = 0, sneaking = false, sprinting = false } = {}) {
    this.pos = pos.slice();
    this.vel = [0, 0, 0];
    this.yaw = yaw;
    this.sneaking = sneaking;
    this.sprinting = sprinting;
    this.onGround = false;
    this.horizontalCollision = false;
    this.jumpCooldown = 0;
  }

  get eyeHeight() {
    if (this.swimming) return PHYS.swimEye;
    return this.sneaking ? PHYS.sneakEye : PHYS.eye;
  }

  get eyeY() { return this.pos[1] + this.eyeHeight; }

  /* 流体高度：EntityFluidInteraction.update 的简化版——
   * 取 AABB 覆盖到的所有流体格，height = max(blockY + fluidHeight) - 脚底，
   * 眼睛单独判一次「在不在液面下」。方块当整格，不做流动推挤。 */
  sampleFluid(world, box, eyeY) {
    const out = { water: 0, lava: 0, eyeWater: false, eyeLava: false };
    if (!world.fluidAt) return out;
    const x0 = Math.floor(box[0]), x1 = Math.ceil(box[3]) - 1;
    const y0 = Math.floor(box[1]), y1 = Math.ceil(box[4]) - 1;
    const z0 = Math.floor(box[2]), z1 = Math.ceil(box[5]) - 1;
    const ex = Math.floor((box[0] + box[3]) / 2), ez = Math.floor((box[2] + box[5]) / 2);
    for (let x = x0; x <= x1; x++) {
      for (let y = Math.max(y0, -64); y <= Math.min(y1, 320); y++) {
        for (let z = z0; z <= z1; z++) {
          const f = world.fluidAt(x, y, z);
          if (!f) continue;
          const top = y + f.height;
          if (top < box[1]) continue;
          const h = top - box[1];
          const eye = x === ex && z === ez && eyeY >= y && eyeY <= top;
          if (f.type === 'water') {
            if (h > out.water) out.water = h;
            if (eye) out.eyeWater = true;
          } else {
            if (h > out.lava) out.lava = h;
            if (eye) out.eyeLava = true;
          }
        }
      }
    }
    return out;
  }

  /* 走 / 跑 / 潜行 / 跳 / 游泳：一 tick 一次。
   * 顺序照 LivingEntity.aiStep → travel：先处理跳跃（水里是 jumpInLiquid），
   * 再按 isInWater/isInLava 分支，水里走 travelInWater / travelInLava。 */
  tick(input, world) {
    const { forward = 0, strafe = 0, jump = false, lookY = 0 } = input;
    const sneak = input.sneak ?? this.sneaking;
    const sprint = input.sprint ?? this.sprinting;
    this.sneaking = sneak;
    this.sprinting = sprint && !sneak && forward > 0;

    /* 流体状态先采一次：swimming 要在本 tick 就生效（眼高 0.4） */
    const box0 = aabbOf(this.pos, this.sneaking);
    const eye0 = this.pos[1] + (this.sneaking ? PHYS.sneakEye : PHYS.eye);
    const fl = this.sampleFluid(world, box0, eye0);
    this.fluid = fl;
    /* LivingEntity.onClimbable：脚下这一格是不是 BlockTags.CLIMBABLE */
    this.climb = world.climbable
      ? world.climbable(Math.floor(this.pos[0]), Math.floor(this.pos[1]), Math.floor(this.pos[2]))
      : null;
    /* Entity.updateSwimming：疾跑 + 眼睛泡在可游泳流体里 */
    this.swimming = this.sprinting && (fl.eyeWater || fl.eyeLava);

    /* ── 输入（LocalPlayer.modifyInput） ── */
    let ix = strafe, iz = -forward;                 // 前是 -z
    ix *= PHYS.inputScale; iz *= PHYS.inputScale;
    if (sneak) { ix *= PHYS.sneakMul; iz *= PHYS.sneakMul; }
    [ix, iz] = squareInput(ix, iz);

    const inWater = fl.water > 0;
    const inLava = fl.lava > 0;

    if (inWater || inLava) {
      this.travelFluid(ix, iz, jump, lookY, world, fl, inWater);
    } else {
      this.travelAir(ix, iz, jump, world);
    }
    return this;
  }

  /* LivingEntity.travelInAir 分支（原样保留） */
  travelAir(ix, iz, jump, world) {
    const belowY = Math.floor(this.pos[1] - 0.2);
    const fric = this.onGround ? world.friction(this.pos[0], belowY, this.pos[2]) : 1.0;
    const speedMul = this.sprinting ? PHYS.sprintMul : 1;
    const sp = frictionInfluencedSpeed(this.onGround, fric, PHYS.walkSpeed * speedMul);
    const [ax, az] = inputVector(ix, iz, sp, this.yaw);
    this.vel[0] += ax; this.vel[2] += az;

    if (jump && this.onGround && this.jumpCooldown <= 0) {
      this.jumpFromGround();
    }
    if (this.jumpCooldown > 0) this.jumpCooldown--;

    /* LivingEntity.handleOnClimbable：梯子上水平速度压到 ±0.15，下落最多 -0.15/tick；
     * 潜行（isSuppressingSlidingDownLadder）时把下落压成 0，脚手架除外（脚手架本来就允许慢降）。 */
    if (this.climb) {
      this.vel[0] = Math.max(-0.15, Math.min(0.15, this.vel[0]));
      this.vel[2] = Math.max(-0.15, Math.min(0.15, this.vel[2]));
      this.vel[1] = Math.max(this.vel[1], -0.15);
      if (this.vel[1] < 0 && this.climb !== 'scaffolding' && this.sneaking) this.vel[1] = 0;
    }

    /* Player.maybeBackOffFromEdge：潜行且贴地时，把「走出去脚下就没方块」的那部分位移减半，
     * 一直减到站得住为止——原版站在方块边缘不会掉下去就是这个。 */
    if (this.sneaking && this.onGround && this.vel[1] <= 0) {
      let d = this.vel[0], e = this.vel[2];
      while (d !== 0 && !intersectsSolid(
        [this.pos[0] - PHYS.width / 2 + d, this.pos[1] - PHYS.stepHeight, this.pos[2] - PHYS.width / 2,
          this.pos[0] + PHYS.width / 2 + d, this.pos[1] + PHYS.sneakHeight, this.pos[2] + PHYS.width / 2],
        (x, y, z) => world.solid(x, y, z))) {
        d = Math.abs(d) < 0.05 ? 0 : d * 0.5;
      }
      while (e !== 0 && !intersectsSolid(
        [this.pos[0] - PHYS.width / 2, this.pos[1] - PHYS.stepHeight, this.pos[2] - PHYS.width / 2 + e,
          this.pos[0] + PHYS.width / 2, this.pos[1] + PHYS.sneakHeight, this.pos[2] + PHYS.width / 2 + e],
        (x, y, z) => world.solid(x, y, z))) {
        e = Math.abs(e) < 0.05 ? 0 : e * 0.5;
      }
      this.vel[0] = d; this.vel[2] = e;
    }

    this.moveAxes(world);

    /* 贴着梯子往里推（horizontalCollision）或者按跳 → 每 tick 0.2 往上爬。
     * 出自 handleRelativeFrictionAndCalculateMovement 的
     * (horizontalCollision || jumping) && onClimbable → movement.y = 0.2。 */
    if (this.climb && (this.horizontalCollision || jump)) this.vel[1] = 0.2;

    /* ── 阻力与重力 ── */
    const movementY = this.vel[1] - PHYS.gravity;
    this.vel[0] = this.vel[0] * (fric * PHYS.airDrag);
    this.vel[2] = this.vel[2] * (fric * PHYS.airDrag);
    this.vel[1] = movementY * PHYS.verticalDrag;
  }

  jumpFromGround() {
    this.vel[1] = Math.max(PHYS.jumpPower, this.vel[1]);
    if (this.sprinting) {
      const r = (this.yaw * Math.PI) / 180;
      this.vel[0] += -Math.sin(r) * PHYS.sprintJumpBoost;
      this.vel[2] += Math.cos(r) * PHYS.sprintJumpBoost;
    }
    this.onGround = false;
    this.jumpCooldown = 10;
  }

  /* LivingEntity.travelInFluid：水里 0.02 输入、水平 0.8/疾跑 0.9 阻力、竖直 0.8，
   * 再叠 getFluidFallingAdjustedMovement（每 tick 额外 -gravity/16），
   * 跳跃（jumpInLiquid +0.04）负责上浮，潜行 goDownInWater -0.04 下潜。 */
  travelFluid(ix, iz, jump, lookY, world, fl, inWater) {
    const deep = inWater ? fl.water : fl.lava;
    /* aiStep：jumping 且有流体 → +0.04；否则贴地才是真跳（浅水 0.4 以下照常跳） */
    if (jump) {
      if (deep > (this.onGround ? PHYS.fluidJumpThreshold : 0)) this.vel[1] += PHYS.jumpInLiquid;
      else if (this.onGround && this.jumpCooldown <= 0) this.jumpFromGround();
    }
    if (this.jumpCooldown > 0) this.jumpCooldown--;
    if (this.sneaking && inWater) this.vel[1] -= PHYS.downInWater;

    /* Player.travel 的游泳抬头/低头补偿 */
    if (this.swimming) {
      const mult = lookY < -0.2 ? 0.085 : 0.06;
      const above = world.fluidAt?.(Math.floor(this.pos[0]), Math.floor(this.pos[1] + 1.0 - 0.1), Math.floor(this.pos[2]));
      if (lookY <= 0 || jump || above) {
        this.vel[1] += (lookY - this.vel[1]) * mult;
      }
    }

    const [ax, az] = inputVector(ix, iz, PHYS.fluidSpeed, this.yaw);
    this.vel[0] += ax; this.vel[2] += az;

    const oldY = this.pos[1];
    const isFalling = this.vel[1] <= 0;
    this.moveAxes(world);
    if (this.horizontalCollision && this.climb) this.vel[1] = 0.2;

    if (inWater) {
      const slowDown = this.sprinting ? 0.9 : PHYS.waterDrag;
      this.vel[0] *= slowDown;
      this.vel[2] *= slowDown;
      this.vel[1] *= PHYS.waterDrag;
      this.vel[1] = this.fluidFallingAdjusted(isFalling, this.vel[1]);
    } else if (deep > PHYS.fluidJumpThreshold) {
      this.vel[0] *= PHYS.lavaDrag;
      this.vel[1] *= PHYS.lavaDrag;
      this.vel[2] *= PHYS.lavaDrag;
    } else {
      this.vel[0] *= PHYS.lavaDrag;
      this.vel[2] *= PHYS.lavaDrag;
      this.vel[1] *= 0.8;
      this.vel[1] = this.fluidFallingAdjusted(isFalling, this.vel[1]);
    }
    if (!inWater) this.vel[1] -= PHYS.gravity / 4;

    this.jumpOutOfFluid(oldY, jump, world);
  }

  fluidFallingAdjusted(isFalling, vy) {
    if (this.sprinting) return vy;
    const g = PHYS.gravity / 16;
    if (isFalling && Math.abs(vy - 0.005) >= 0.003 && Math.abs(vy - g) < 0.003) return -0.003;
    return vy - g;
  }

  /* LivingEntity.jumpOutOfFluid：贴着池壁往上顶时给 0.3 的起跳，能翻出水面 */
  jumpOutOfFluid(oldY, jump, world) {
    if (!(jump || this.swimming) || !this.horizontalCollision) return;
    const box = aabbOf(this.pos, this.sneaking);
    const blocked = intersectsSolid([box[0], box[1] + 0.6, box[2], box[3], box[4] + 0.6, box[5]],
      (x, y, z) => world.solid(x, y, z));
    if (!blocked) this.vel[1] = 0.3;
  }

  /* Entity.move：Y → X → Z，水平被挡且贴地时尝试上台阶 */
  moveAxes(world) {
    const moveAxis = (axis, delta) => {
      const box = aabbOf(this.pos, this.sneaking);
      const d = sweepBox(box, axis, delta, (x, y, z) => world.solid(x, y, z));
      if (axis === 0 || axis === 2) { if (Math.abs(d - delta) > EPS) this.horizontalCollision = true; }
      else {
        /* 竖直轴：撞到地/顶就把竖直速度清掉；没撞到就说明离地了。
         * onGround 必须在这里重算——只按「这一 tick 是否向下撞到」来定，跟原版 Entity.move 一致。 */
        if (Math.abs(d - delta) > EPS) {
          this.onGround = delta < 0;
          this.vel[1] = 0;
        } else if (delta < 0) {
          this.onGround = false;
        }
      }
      this.pos[axis] += d;
      return d;
    };
    const wasOnGround = this.onGround;
    this.horizontalCollision = false;
    moveAxis(1, this.vel[1]);
    moveAxis(0, this.vel[0]);
    moveAxis(2, this.vel[2]);
    /* 上台阶：水平被挡、脚下有地时，整体抬 stepHeight 再试一次 */
    if (this.horizontalCollision && wasOnGround) {
      const saved = this.pos.slice();
      const dy = sweepBox(aabbOf(this.pos, this.sneaking), 1, PHYS.stepHeight, (x, y, z) => world.solid(x, y, z));
      if (dy > 0) {
        this.pos[1] += dy;
        moveAxis(0, this.vel[0] * 0.001);
        moveAxis(2, this.vel[2] * 0.001);
        this.pos = saved;
      }
    }
  }

}
