import { BUILD_SECONDS, FLOOR_HEIGHT, OPEN_DELAY_SECONDS, RISE_PER_SECOND } from './layout';

const HEAD = `#version 300 es
`;

export const VERTEX =
  HEAD +
  `layout(location=0)in mat3x4 item;
uniform vec4 U[23];
#define PAN U[3].zw
#define ROT U[0]
#define CENTRE U[1].xy
#define DIST U[1].z
#define TARGET_Y U[1].w
#define VIEW U[2].xy
#define FOCAL U[2].z
#define TIME U[2].w
#define BEAM U[4]
#define MARKED U[5]
out vec2 vP;out vec4 vColor;flat out vec4 vInfo,vFace;flat out float vKind,vLight;
vec3 toCam(vec3 p){p.y-=TARGET_Y;p.xz-=PAN;float Z=p.x*ROT.y+p.z*ROT.x;return vec3(p.x*ROT.x-p.z*ROT.y,p.y*ROT.z-Z*ROT.w,DIST+p.y*ROT.w+Z*ROT.z);}
vec2 toPx(vec3 c){return CENTRE+vec2(c.x,-c.y)*FOCAL/c.z;}
vec4 clipOf(vec2 px,float w){return vec4((px.x/VIEW.x*2.-1.)*w,(1.-px.y/VIEW.y*2.)*w,w-200.,w);}
float fogOf(vec2 p){p-=PAN;return clamp(1.5-(min(DIST,1100.)+(p.x*ROT.y+p.y*ROT.x)*ROT.z)/2300.,.65,.9);}
float ease(float x){return smoothstep(0.,1.,x);}
vec2 corner(int i){i%=4;return vec2(i==1||i==2?1:-1,i>1?1:-1);}
void main(){
int k=gl_VertexID%6,s=gl_VertexID/6;
vec2 uv=vec2(k==1||k==2||k==4,k==2||k==4||k==5);
vec4 A=item[0],B=item[1],C=item[2];
int kind=int(C.w);
vKind=C.w;
vLight=C.y;
gl_Position=vec4(2,2,2,1);
if(kind==0){
float x=A.x,z=A.y,q=A.z,up=ease(TIME*${RISE_PER_SECOND}-B.w),h=A.w*${FLOOR_HEIGHT}*up,near=DIST+((x-PAN.x)*ROT.y+(z-PAN.y)*ROT.x)*ROT.z;
int face=s%5,order=0;
vec3 eye=vec3(PAN.x-DIST*ROT.z*ROT.y,TARGET_Y-DIST*ROT.w,PAN.y-DIST*ROT.z*ROT.x);
bvec4 see=bvec4(eye.z<z-q,eye.x>x+q,eye.z>z+q,eye.x<x-q);
if(up<=0.||near<110.||(face<4?!see[face]:s>4))return;
for(int j=0;j<4&&j<face;j++)if(see[j])order++;
vec3 p;
if(face<4){vec2 m=mix(corner(face),corner(face+1),uv.x);p=vec3(x+m.x*q,uv.y*h,z+m.y*q);}
else p=vec3(x+(uv.x*2.-1.)*q,h,z+(uv.y*2.-1.)*q);
vP=vec2(uv.x,face<4?uv.y*h:uv.y);
vInfo=vec4(s>4?-B.x:B.x,B.y,B.z,C.x);
float stood=floor(C.z*.5),other=(1.-(U[22].x<0.?mod(C.z,2.):step(U[22].x,stood)*step(stood+.5,U[22].y)))*U[22].z;
vFace=vec4(face<4?order:-1,fogOf(A.xy)*(1.-.85*other),floor(A.w*up),near<900.);
if(s>4)p.y=-p.y;
vec3 c=toCam(p);
gl_Position=clipOf(toPx(c),c.z);
return;
}
if(kind==1){vFace=A;gl_Position=vec4(uv*2.-1.,-1,1);return;}
vec3 a,b;float w=1.;vec2 tone=vec2(1,1);bool top=false;
if(kind==2){a=A.xyz;b=B.xyz;tone=vec2(0,C.x);}
else if(kind==3){
vec2 lamp=A.xy+A.zw*fract(B.x+TIME*B.y);
a=b=vec3(lamp.x,1,lamp.y);
float depth=toCam(a).z;
if(depth<140.)return;
w=max(1.3,3.4*FOCAL/depth);
tone=B.y>0.?vec2(1,.95):vec2(0,.8);
}else if(kind==4){
float up=ease((TIME-${BUILD_SECONDS + OPEN_DELAY_SECONDS}-B.w*.6)/1.4),floors=A.w*.62*up;
if(up<=0.)return;
tone.y=.35+.5*fogOf(A.xy);
w=1.2;
vec2 m=A.xy+corner(s)*A.z,n=A.xy+corner(s+1)*A.z;
if(s<4){a=vec3(m.x,0,m.y);b=vec3(m.x,floors*${FLOOR_HEIGHT},m.y);}
else if(s>7){float y=float((s-8)/4*2);if(y>floors)return;a=vec3(m.x,y*${FLOOR_HEIGHT},m.y);b=vec3(n.x,y*${FLOOR_HEIGHT},n.y);}
else{
float turn=TIME*.35+B.y*6.;
vec3 e=vec3(cos(turn),0,sin(turn)),mast=vec3(A.x+A.z+6.,(A.w*${FLOOR_HEIGHT}+42.)*up,A.y);
w=1.8;
if(s==4){a=vec3(mast.x,0,mast.z);b=mast;}
else if(s==5){a=mast-e*20.;b=mast+e*58.;}
else if(s==6){a=mast+e*43.5;b=a-vec3(0,26.+14.*sin(TIME*.9),0);w=1.;}
else{a=b=mast;w=3.+2.*abs(sin(TIME*2.2));tone.y=1.;}
}
}else if(kind==5){
if(TIME*${RISE_PER_SECOND}-B.w<1.)return;
float h=A.w*${FLOOR_HEIGHT},fog=fogOf(A.xy);
a=vec3(A.x,h,A.y);b=vec3(A.x,h+30.,A.y);
if(s==0)tone=vec2(0,.7*fog);
else{
if(sin(TIME*2.+B.y*9.)<=0.)return;
a=b;w=max(2.,3.6*FOCAL/toCam(b).z);tone.y=fog;
}
}else if(s==4){
if(BEAM.w<=0.)return;
a=BEAM.xyz;b=vec3(BEAM.x,BEAM.w,BEAM.z);w=2.4;tone=uv.x>0.?vec2(0):vec2(1,.95);
}else{
if(MARKED.z==0.)return;
vec2 m=MARKED.xy+corner(s)*abs(MARKED.z),n=MARKED.xy+corner(s+1)*abs(MARKED.z);
a=vec3(m.x,MARKED.w,m.y);b=vec3(n.x,MARKED.w,n.y);w=2.;top=MARKED.z<0.;
}
vec3 m=toCam(a),n=toCam(b);
if(m.z<120.||n.z<120.)return;
vec2 p=toPx(m),q=toPx(n),d=q-p;
bool point=length(d)<1e-4;
d=point?vec2(1,0):normalize(d);
vec2 at=mix(p,q,uv.x)+(vec2(-d.y,d.x)*(uv.y*2.-1.)+(point?d*(uv.x*2.-1.):vec2(0)))*w*.5;
vColor=vec4(mix(vec3(0,1,.255),vec3(.902,1,.902),tone.x),tone.y);
gl_Position=clipOf(at,mix(m.z,n.z,uv.x));
gl_Position.z-=.5;
if(top)gl_Position.z=-gl_Position.w;
}`;

export const FRAGMENT =
  HEAD +
  `precision highp float;precision highp int;
in vec2 vP;in vec4 vColor;flat in vec4 vInfo,vFace;flat in float vKind,vLight;out vec4 o;
uniform vec4 U[23];uniform sampler2D T;
#define TIME U[2].w
float under(vec4 box,vec2 p){if(box.z<=box.x)return 0.;vec2 d=max(max(box.xy-p,p-box.zw),0.);return 1.-smoothstep(0.,56.,length(d));}
vec3 bright(vec2 uv,float lod){vec3 c=textureLod(T,uv,lod).rgb;return c*smoothstep(.12,.62,c.g);}
void main(){
vec2 at=vec2(gl_FragCoord.x,U[2].y*U[3].y-gl_FragCoord.y)/U[3].y;
float dim=0.;for(int i=6;i<22;i++)dim=max(dim,under(U[i],at));dim*=1.-U[22].w;
if(vKind>1.5){o=vec4(vColor.rgb*vColor.a,vColor.a)*(1.-.86*dim);}
else if(vKind>.5){
vec2 size=vec2(textureSize(T,0)),uv=gl_FragCoord.xy*vFace.y/size;vec3 glow=vec3(0);
if(vFace.x>0.){
for(float a=0.;a<6.;a+=.785){vec2 d=vec2(cos(a),sin(a))/size;glow+=bright(uv+d*3.,1.)+bright(uv+d*14.,3.);}
glow*=vFace.x/8.;
}else glow=textureLod(T,uv,0.).rgb;
o=vec4(glow,max(glow.r,max(glow.g,glow.b)));
}else{
float fog=vFace.y,cols=abs(vInfo.x),body=vLight<0.?.86:1.,pane=vInfo.w>0.?1.:vLight<0.?.5:.6;int order=int(vFace.x);
if(order<0){
vec2 e=min(vP,1.-vP)/max(fwidth(vP),vec2(1e-5));
o=vec4(vec3(0,6.+(34.+vInfo.y*24.)*fog,16.*fog)/255.*(1.-.45*dim)*body+(vLight>0.?vec3(0,1,.255):vec3(0,.36,.09)*body)*fog*(1.-.8*dim)*(1.-clamp(min(e.x,e.y)-.3,0.,1.)),1);return;}
vec3 color=(order==0?vec3(0,6.+24.*fog,10.*fog):vec3(0,4.+13.*fog,6.*fog))/255.*(.72+.5*smoothstep(0.,160.,vP.y))*body;
float floors=vFace.z,column=min(floor(vP.x*cols),cols-1.),level=floor(vP.y/${FLOOR_HEIGHT});
if(level<floors){
int slot=(int(level)*int(cols)+int(column))*2+(order&1);
bool on=texelFetch(T,ivec2(slot,int(vInfo.z)),0).r>0.&&(slot*7+int(floor(TIME*1.5+vInfo.y*20.)))%23!=0;
vec2 d=vP-vec2((column+.5)/cols,(level+.55)*${FLOOR_HEIGHT}),c2=clamp((vec2(.29/cols,2.5)-abs(d))/max(fwidth(vP),vec2(1e-6))+.5,0.,1.);
float cover=c2.x*c2.y;
vec3 wall=vec3(0,1,.255),lamp=vInfo.w>0.?vec3(.902,1,.902):wall;
if(on)color=mix(color,lamp,clamp(fog*.92,0.,1.)*cover*(1.-.9*dim)*pane);
else color=mix(color,wall,vFace.w*fog*.15*cover*(1.-.8*dim)*body);
}
color+=vec3(0,.24,.06)*body*fog*(1.-.7*dim)*(1.-clamp(min(vP.x,1.-vP.x)/max(fwidth(vP.x),1e-5)-.2,0.,1.));
float kept=vInfo.x<0.?.55*exp(-vP.y/70.):1.;
o=vec4(color*kept,kept);
}}`;
