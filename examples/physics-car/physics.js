/**
 * Advance the car in normalized track coordinates.
 *
 * @param car - Position, heading in radians and speed, updated in place.
 * @param input - Current movement and held brake and boost actions.
 * @param dt - Elapsed simulation time in seconds.
 */
export function stepCar(car, input, dt) {
  const throttle = -input.movement.y,
    steer = input.movement.x;
  const brake = input.actions.action1.held,
    boost = input.actions.action2.held;
  const acceleration = boost ? 0.85 : 0.48;
  car.speed += throttle * acceleration * dt;
  // Exponential damping gives the same coasting decay across frame rates.
  car.speed *= Math.exp(-(brake ? 7 : 1.1) * dt);
  car.speed = Math.max(-0.16, Math.min(boost ? 0.55 : 0.34, car.speed));
  car.angle += steer * car.speed * dt * (brake ? 12 : 7);
  car.x += Math.cos(car.angle) * car.speed * dt;
  car.y += Math.sin(car.angle) * car.speed * dt;
  const x = Math.max(0.035, Math.min(0.965, car.x)),
    y = Math.max(0.035, Math.min(0.965, car.y));
  if (x !== car.x || y !== car.y) car.speed = 0;
  car.x = x;
  car.y = y;
}
