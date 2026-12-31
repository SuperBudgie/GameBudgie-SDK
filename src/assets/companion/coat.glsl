#version 300 es
 precision highp float;
 in vec3 N,C;
 in vec2 uv;
 flat in float kind; in float ao;
 uniform vec4 pose;
 uniform sampler2D atlas;
 out vec4 frag;
 void main(){
  vec3 n=normalize(N);
  bool wing=kind==3.,eye=kind==5.||kind==6.;
  vec2 tile=kind==1.?vec2(0,0):wing?vec2(1,0):(kind==4.||kind==7.)?vec2(0,1):vec2(1,1);
  vec4 coat=texture(atlas,(uv+tile)*.5);
  vec3 key=normalize(vec3(-.62,-.84,1.));
  float d=max(0.,dot(n,key));
  float rim=pow(max(0.,dot(normalize(vec3(-.78,.37,.6)),n)),2.);
  vec3 shade=C*(vec3(.75,.73,.77)+vec3(.34,.30,.26)*d)*mix(.23,1.,ao);
  float coverage=kind==0.?0.:smoothstep(.36,.94,coat.a);
  vec3 rgb=mix(shade,coat.rgb,coverage);
  if(kind==1.||wing){
    rgb*=.965+.06*d; if(kind==1.)rgb*=mix(.69,1.,max(ao,1.-smoothstep(.29,.46,uv.y)));
    rgb+=vec3(.245,.126,.055)*rim;
  }
  if(eye)rgb=mix(rgb,vec3(.092,.059,.085),smoothstep(.46,.92,pose.w));
  frag=vec4(rgb,1.);
 }
