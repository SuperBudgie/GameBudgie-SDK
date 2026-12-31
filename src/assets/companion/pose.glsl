#version 300 es
 precision highp float;
 layout(location=0) in vec3 position;
 layout(location=1) in vec3 normal;
 layout(location=2) in vec3 color;
 layout(location=3) in float material;
 layout(location=4) in float occlusion;
 uniform vec4 pose;
 uniform vec3 controls;
 out vec3 N,C;
 out vec2 uv;
 flat out float kind; out float ao;
 mat2 rot(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
 void main(){
  vec3 p=position/4500.,n=normal;
  // The four orthographic Blender bakes share the same camera in rest space.
  uv=vec2(.5+p.x/6.6,.5-(p.z-3.15)/6.6);
  bool wings=material==3.;
  bool pad=material==4.||material==7.;
  if(material==5.||material==6.){
    vec2 center=material==5.?vec2(-.95,5.1):vec2(1.04,4.89);
    float across=(p.x-center.x)/.42;
    float lid=center.y-.055-.038*across+.092*across*across;
    p.z=mix(p.z,lid+.101*(p.z-center.y),pose.w);
    p.y-=.045*pose.w;
  }
  if(wings||pad){
    // Distal wing feathers stay on the controller. The shoulder moves less.
    float grip=pad?1.:mix(.19,1.,smoothstep(.62,2.23,-p.y));
    vec3 pivot=vec3(0.,-2.1,1.67);
    vec3 q=p-pivot;
    mat2 bank=rot(-.14*controls.x);
    mat2 yaw=rot(.104*controls.x);
    mat2 pitch=rot(-.072*controls.y);
    q.yz=pitch*q.yz;
    q.xz=bank*q.xz;
    q.xy=yaw*q.xy;
    q+=pivot+vec3(.115*controls.x,-.045*controls.y,.116*controls.y+.12*pose.z);
    if(material==7. && p.z>2.07)q.y+=.055*controls.z;
    p=mix(p,q,grip);
    if(wings){
      p.z+=.067*(1.-grip)*abs(controls.x);
      p.z-=.049*controls.z*grip*smoothstep(.2,1.,p.x);
    }
    n.yz=pitch*n.yz;n.xz=bank*n.xz;n.xy=yaw*n.xy;
  }else if(material!=0.){
    float head=material==1.?smoothstep(2.68,3.28,p.z):1.;
    float torso=smoothstep(.62,2.57,p.z);
    mat2 yaw=rot(pose.x*(.078*torso+.33*head));
    mat2 nod=rot(-.145*pose.y*head);
    mat2 bank=rot(-pose.x*(.027*torso+.065*head));
    p.z-=3.78;
    p.yz=nod*p.yz;n.yz=nod*n.yz;
    p.xz=bank*p.xz;n.xz=bank*n.xz;
    p.xy=yaw*p.xy;n.xy=yaw*n.xy;
    p.z+=3.78;
  }
  p.z+=pose.z*.245;
  gl_Position=vec4(p.x*40./180.,(p.z*40.-170.)/270.,p.y*.18,1.);
  N=n;C=color;kind=material;ao=occlusion;
 }
