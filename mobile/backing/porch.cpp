#include <cmath>
#include <cstdio>
#include <algorithm>
#include <random>
#include <vector>
using namespace std;
constexpr int S=44100,N=80*S;
constexpr double B=.625, tau=6.28318530718;
float mix[4][N][2];
mt19937 rng(512130);
double noise(){return rng()/2147483648.-1.;}
struct LP{double a,v=0; LP(double f):a(1-exp(-tau*f/S)){} double f(double x){return v+=a*(x-v);}};
double pitch(double n){return 440*exp2((n-69)/12);}
void add(int bus,int i,double x,double p){
 i%=N; {mix[bus][i][0]+=x*(1-p);mix[bus][i][1]+=x*(1+p);}
}
void drum(char kind,double beat,double vel,double pan=0){
 int start=S*(.055+beat*B+.002*noise());
 double dur=kind=='c'?3:kind=='h'?.18:kind=='o'?.7:.65;
 LP lo(5400),air(11200),snap(1600),sub(650);
 double tune=1+.025*noise(),ph=0;
 for(int j=0;j<S*dur;j++){
  double t=j/double(S),r=noise(),a=air.f(r)-lo.f(r),b=snap.f(r)-sub.f(r),x;
  if(kind=='k'){
   ph+=tau*(52+108*exp(-t*55)+25*exp(-t*19))/S;
   x=.77*tanh(1.75*sin(ph))*exp(-t*8.7)+.3*lo.v*exp(-220*t)+.21*sin(2*ph)*exp(-24*t);
  }else if(kind=='s'){
   double w=tau*t*tune;
   x=(.44*sin(w*185+1.5*(1-exp(-100*t)))+.23*sin(w*332)+.11*sin(w*517))*exp(-t*19);
   x+=.68*(lo.v-snap.v+.38*a)*exp(-t*15)+.36*b*exp(-t*12)+.24*r*exp(-t*150);
  }else if(kind=='t'){
   ph+=tau*tune*((pan<0?144:98)+38*exp(-30*t))/S;
   x=(.57*sin(ph)+.14*sin(ph*1.56))*exp(-9*t)+.25*lo.v*exp(-75*t);
  }else{
   double z=0;
   for(double f:{3471.,4693.,5723.,6887.,8089.,10237.})z+=sin(t*tau*f*tune+.6*sin(t*2017));
   double decay=kind=='c'?1.95:kind=='o'?7:41;
   x=(a+.16*(r-air.v)+.022*z)*exp(-decay*t)+.19*(lo.v-snap.v)*exp(-decay*2*t);
   if(kind=='c')x+=.28*(air.v-snap.v)*exp(-3*t);
  }
  add(0,start+j,x*vel*min(1.,t*1400)*min(1.,(dur-t)*40),pan);
 }
}
int transpose;
void stringNote(int bus,double at,double length,int note,double vel,double pan,bool muted=false){
 bool bass=bus==1; note+=transpose; if(note<(bass?28:40))note+=12;
 double f=pitch(note+(bass?.012:.028)*noise()+(bus==3?.037:0)),pick=(bass?.215:.154)+.032*noise();
 int frames=S*(length*B+.065),start=S*(.055+at*B);
 vector<float> y(frames);
 for(int k=1;k<=min(62,int((bass?3700:9500)/f));k++){
  double hz=f*k*sqrt(1+(bass?.000008:.000015)*k*k);
  double amp=sin(tau*.5*k*pick)*sin(tau*.5*k*(bass?.32:.247))/pow(k,bass?1.47:1.18);
  if(!bass)amp*=1+.75*exp(-pow((hz-280)/85,2))+.6*exp(-pow((hz-1800)/600,2));
  double d=exp(-( (bass?1.1:1.45)+.22*k+.012*k*k+(muted?17:0))/S),u=cos(tau*hz/S)*d,v=sin(tau*hz/S)*d;
  double re=amp,im=amp*.12*noise();
  for(int j=0;j<frames;j++){
   y[j]+=im;
   double next=u*re-v*im;im=u*im+v*re;re=next;
  }
 }
 LP l(bass?1200:6400),h(bass?120:1900);
 for(int j=0;j<frames;j++){
  double t=j/double(S);
  double x=y[j]+(bass?.09:.26)*(l.f(noise())-h.f(l.v))*exp(-t*(bass?92:135));
  double release=max(0.,t-length*B);
  add(bus,start+j,x*vel*min(1.,t*650)*exp(-release*77),pan);
 }
}
int notes[][6]={{-1,48,52,55,60,64},{-1,45,52,55,60,64},{41,-1,53,57,60,64},{43,47,50,55,59,67},{40,48,52,55,60,64},{-1,-1,50,57,60,65},{43,-1,50,55,60,67},{-1,45,52,57,60,64},{-1,47,50,55,59,67},{40,47,52,55,59,64}};
int roots[]={36,33,29,31,28,38,31,33,35,28};
int bars[]={0,1,2,3,4,5,2,6,0,1,2,3,4,5,2,6,7,2,0,8,7,5,2,6,0,1,2,3,4,5,2,6,0};
void strum(int bar,double beat,double len,double v,int first,int last,bool up=false,bool mute=false,int bus=2){
 int ch=bars[bar]; if(ch==6&&beat>=2)ch=3;
 double at=bar*4+beat+.009*noise()+(bus==3?.025:0);
 for(int n=first;n<=last;n++){
  int ix=up?last+first-n:n;
  if(notes[ch][ix]<0)continue;
  double lag=(n-first)*(.009+.003*noise());
  stringNote(bus,at+lag,len-lag,notes[ch][ix],v*(1+.095*noise()),bus==2?-.38:.43,mute);
 }
}
int main(int argc,char**argv){
 if(argc!=3)return 1;
 int key=atoi(argv[1]), minor=atoi(argv[2]);
 rng.seed(512130+key+12*minor);
 transpose=(key+12-9*minor)%12;
 if(transpose>7)transpose-=12;
 int minorBars[]={7,2,0,3,1,5,9,3,7,2,0,3,1,5,2,9,5,3,0,9,7,5,2,3,7,2,0,3,1,5,2,9};
 if(minor)copy(minorBars,minorBars+32,bars);
 if(key%3==1)for(int i:{0,8,24})swap(bars[i+1],bars[i+2]);
 if(key%3==2)for(int i:{0,8,24})swap(bars[i+2],bars[i+5]);
 bars[32]=bars[0];
 for(int i=0;i<32;i++){
  int t=i*4,c=bars[i],r=roots[c],fifth=(c==4?36:c==8?38:r+7),next=roots[bars[i+1]];
  bool fill=i%8==7,bridge=i>=16&&i<24;
  auto bass=[&](double b,int n,double l,double v){stringNote(1,t+b+.008,l,n,v,0);};
  bass(0,r,1.28,1.07);bass(1.51,fifth,.37,.74);bass(2,r,fill?.77:1.12,.97);
  if(!fill){if(i%2)bass(3.02,r+12,.31,.62);bass(3.51,(next==28?29:next==35?36:next==33?35:next==29?31:next==31?29:next==36?35:36),.39,.74);}
  else {bass(3,31,.35,.85);bass(3.5,35,.38,.75);}
  if(i%8==0)drum('c',t,.49,.22);
  drum('k',t,1);drum('k',t+2,.94);if(!bridge)drum('k',t+1.51,.67);
  if(i%2&&!fill)drum('k',t+3.51,.67);
  drum('s',t+1.016,.86);drum('s',t+3.013,.93);
  if(i%4==2)drum('s',t+2.77,.2);
  for(int j=0;j<(fill?6:8);j++)drum((j==7&&i%4==3)?'o':'h',t+j*.5+(j%2?.018:0),(.33+.03*noise())*(j%2?.68:1),-.21);
  if(fill){drum('s',t+2.76,.38);drum('t',t+3.27,.72,-.28);drum('t',t+3.5,.81,.26);drum('s',t+3.76,.61);}
  strum(i,0,.84,.33,0,5);
  strum(i,1,.21,.25,1,4,false,true);
  strum(i,1.52,.43,.24,2,5,true);
  strum(i,2,bridge?.84:.39,.29,0,4);
  if(!bridge)strum(i,2.52,.37,.23,2,5,true);
  strum(i,3,fill?.64:.19,.22,2,5,false,!fill);
  if(!fill)strum(i,3.52,.32,.21,3,5,true);
  if(i>=8){
   strum(i,.51,1.21,.18,3,5,true,false,3);
   strum(i,2.52,1.18,.17,2,4,true,false,3);
  }
 }

 for(int c=0;c<2;c++){
  LP amp(4300),dc(103),low(78),low2(50);
  for(int i=0;i<N;i++){
   auto &a=mix[2][i][c];
   double x=a+.74*mix[3][i][c];
   a=amp.f(tanh(1.75*(x-dc.f(x))));
   mix[1][i][c]=tanh(mix[1][i][c]*1.5);
  }
 }
 for(int i=0;i<N;i++)for(int c=0;c<2;c++){
  double x=.83*mix[0][i][c]+.62*mix[1][i][c]+.47*mix[2][i][c];
  for(int j=0;j<28;j++){
   int offset=753+100*j+13*j*j+((c+j)%2)*339;
   int q=(i+N-offset)%N; x+=.046*exp(-.081*j)*(mix[2][q][1-c]+mix[0][q][c])*(j%3?1:-1);
  }
  float v=.89*tanh(x*1.18)*min(1.,min(i,N-1-i)/100.);fwrite(&v,4,1,stdout);
 }
}
