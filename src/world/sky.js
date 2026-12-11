/* Sun direction on the vanilla sky plane.
 *
 * SkyRenderer.renderSunMoonAndStars does:
 *     poseStack.rotateDegrees(Axis.YP, -90.0F);   // 把 XY 平面转到东西向
 *     poseStack.rotate(Axis.XP, sunAngle);        // 沿这个平面转一天
 * and the sun quad sits at (0, 0, -100) before that, so the direction works out to
 *     dir = (cos a, sin a, 0)
 * i.e. due east at sunrise, straight up at noon, due west at sunset and *no* azimuth tilt.
 * The old table here used a 0.83 rad tilt vanilla does not have; it is gone.
 */
//    GitHub@StarsailsClover
export function sunDir(hour) {
  const th = ((hour - 6) / 12) * Math.PI;
  return [Math.cos(th), Math.sin(th), 0];
}
