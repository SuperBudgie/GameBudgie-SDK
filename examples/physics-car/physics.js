/** Advance a car in normalized track coordinates using seconds and held inputs. */
export function stepCar(car,input,dt){
  const throttle=-input.movement.y,steer=input.movement.x;
  const brake=input.actions.action1.held,boost=input.actions.action2.held;
  const acceleration=boost?.85:.48;
  car.speed+=throttle*acceleration*dt;
  car.speed*=Math.exp(-(brake?7:1.1)*dt);
  car.speed=Math.max(-.16,Math.min(boost?.55:.34,car.speed));
  car.angle+=steer*car.speed*dt*(brake?12:7);
  car.x+=Math.cos(car.angle)*car.speed*dt;
  car.y+=Math.sin(car.angle)*car.speed*dt;
  const x=Math.max(.035,Math.min(.965,car.x)),y=Math.max(.035,Math.min(.965,car.y));
  if(x!==car.x||y!==car.y)car.speed=0;
  car.x=x;car.y=y;
}
