// Core ML front ends. The two branches of HTDemucs use the same normalized
// signal, with a periodic Hann window and an orthonormal 4096 point FFT.
#import <CoreML/CoreML.h>
#import <Accelerate/Accelerate.h>
#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>

enum { L=131072, F=4096, K=2048, T=128, Hop=1024, Over=32768 };
static NSURL *url(const char *path){return [NSURL fileURLWithPath:@(path)];}
static MLModel *model(NSString *name,const char *base,NSError **error){
    NSURL *dir=base?url(base):NSBundle.mainBundle.resourceURL;
    MLModelConfiguration *config=[MLModelConfiguration new];
    config.computeUnits=MLComputeUnitsCPUAndGPU;
    return [MLModel modelWithContentsOfURL:[dir URLByAppendingPathComponent:[name stringByAppendingString:@".mlmodelc"]] configuration:config error:error];
}
static MLMultiArray *tensor(NSArray *shape){
    return [[MLMultiArray alloc] initWithShape:shape dataType:MLMultiArrayDataTypeFloat32 error:nil];
}
static id<MLFeatureProvider> predict(MLModel *net,NSDictionary *input,NSError **error){
    MLDictionaryFeatureProvider *features=[[MLDictionaryFeatureProvider alloc] initWithDictionary:input error:error];
    return features?[net predictionFromFeatures:features error:error]:nil;
}

// Decode via the system converter, with a hard duration limit and bounded buffers.
int GLPCM(const char *source,const char *path,int rate){
    @autoreleasepool {
        ExtAudioFileRef file=NULL;
        if(ExtAudioFileOpenURL((__bridge CFURLRef)url(source),&file))return 1;
        FILE *out=fopen(path,"wb");
        if(!out){ExtAudioFileDispose(file);return 2;}
        int rc=0;
        UInt32 channels=rate==44100?2:1;
        UInt32 bytes=channels==2?8:2;
        AudioStreamBasicDescription fmt={rate,kAudioFormatLinearPCM,
            kAudioFormatFlagIsPacked|(channels==2?kAudioFormatFlagIsFloat:kAudioFormatFlagIsSignedInteger),
            bytes,1,bytes,channels,bytes*8/channels,0};
        rc=ExtAudioFileSetProperty(file,kExtAudioFileProperty_ClientDataFormat,sizeof fmt,&fmt);
        NSMutableData *buf=[NSMutableData dataWithLength:16384*bytes];
        int total=0;
        while(!rc){
            UInt32 count=16384;
            AudioBufferList list={1,{{channels,16384*bytes,buf.mutableBytes}}};
            rc=ExtAudioFileRead(file,&count,&list);
            if(rc || !count)break;
            if(fwrite(buf.bytes,bytes,count,out)!=count){rc=3;break;}
            total+=count;
            if(rate==8000 && total>=90*rate)break;
            if(total>901*rate){rc=4;break;}
        }
        if(fclose(out)!=0 || !total)rc=5;
        ExtAudioFileDispose(file);
        return rc;
    }
}

typedef struct {
    float window[F], x[F], real[K], imag[K], history[2][Over];
} Filter;
static void transform(Filter *w,FFTSetup fft,float *input,float *bins,int channel){
    DSPSplitComplex z={w->real,w->imag};
    for(int t=0;t<T;t++){
        for(int i=0;i<F;i++){
            int n=t*Hop-1536+i;
            if(n<0)n=-n;
            if(n>=L)n=2*L-2-n;
            w->x[i]=input[n]*w->window[i];
        }
        vDSP_ctoz((DSPComplex*)w->x,2,&z,1,K);
        vDSP_fft_zrip(fft,&z,1,12,FFT_FORWARD);
        w->imag[0]=0;
        for(int k=0;k<K;k++){
            int index=((2*channel)*K+k)*T+t;
            bins[index]=w->real[k]/128;
            bins[index+K*T]=w->imag[k]/128;
        }
    }
}
static void reconstruct(Filter *w,FFTSetup fft,float *samples,MLMultiArray *bins,int c){
    DSPSplitComplex z={w->real,w->imag};
    float *data=bins.dataPointer;
    int sc=bins.strides[1].intValue,sf=bins.strides[2].intValue,st=bins.strides[3].intValue;
    for(int t=0;t<T;t++){
        for(int k=0;k<K;k++){
            int ix=2*c*sc+k*sf+t*st;
            w->real[k]=data[ix];
            w->imag[k]=data[ix+sc];
        }
        w->imag[0]=0;
        vDSP_fft_zrip(fft,&z,1,12,FFT_INVERSE);
        vDSP_ztoc(&z,1,(DSPComplex*)w->x,2,K);
        for(int i=0;i<F;i++){
            int n=t*Hop-1536+i;
            if(n>=0 && n<L)samples[n]+=w->x[i]*w->window[i]/96;
        }
    }
}

typedef void (*GLProgress)(int,int);
int GLSeparate(const char *base,const char *input,const char *backing,const char *vocals,GLProgress progress){
    @autoreleasepool {
        NSError *err=nil;
        MLModel *net=model(@"Separate",base,&err);
        if(!net){NSLog(@"%@",err);return 1;}
        NSData *raw=[NSData dataWithContentsOfURL:url(input) options:NSDataReadingMappedAlways error:&err];
        const float *src=raw.bytes;
        int frames=(int)(raw.length/8);
        if(!frames || frames>901*44100)return 2;
        AVAudioFile *music=[[AVAudioFile alloc] initForWriting:url(backing) settings:
            @{AVFormatIDKey:@(kAudioFormatMPEG4AAC),AVSampleRateKey:@44100,AVNumberOfChannelsKey:@2,AVEncoderBitRateKey:@192000} error:&err];
        AVAudioFormat *mono=[[AVAudioFormat alloc] initStandardFormatWithSampleRate:44100 channels:1];
        AVAudioFile *voice=[[AVAudioFile alloc] initForWriting:url(vocals) settings:mono.settings error:&err];
        if(!voice||!music)return 3;
        AVAudioPCMBuffer *m=[[AVAudioPCMBuffer alloc] initWithPCMFormat:music.processingFormat frameCapacity:L];
        AVAudioPCMBuffer *v=[[AVAudioPCMBuffer alloc] initWithPCMFormat:voice.processingFormat frameCapacity:L];
        NSMutableData *storage=[NSMutableData dataWithLength:sizeof(Filter)];
        Filter *w=storage.mutableBytes;
        for(int i=0;i<F;i++)w->window[i]=.5f-.5f*cosf(2*M_PI*i/F);
        FFTSetup fft=vDSP_create_fftsetup(12,kFFTRadix2);
        if(!fft)return 4;
        @try {
            for(int start=0;start<frames;start+=L-Over) @autoreleasepool {
                int len=MIN(L,frames-start),written=len==frames-start?len:L-Over;
                MLMultiArray *mix=tensor(@[@1,@2,@(L)]),*spec=tensor(@[@1,@4,@(K),@(T)]);
                if(!mix||!spec)return 5;
                float *x=mix.dataPointer;
                memset(x,0,2*L*sizeof(float));
                double sum=0,square=0;
                for(int i=0;i<len;i++){
                    double a=.5*(src[2*(start+i)]+src[2*(start+i)+1]);
                    sum+=a;square+=a*a;
                }
                double mean=sum/len,scale=sqrt(MAX(.000001,square/len-mean*mean));
                for(int c=0;c<2;c++){
                    for(int i=0;i<len;i++)x[c*L+i]=(src[2*(start+i)+c]-mean)/scale;
                    transform(w,fft,x+c*L,spec.dataPointer,c);
                }
                id<MLFeatureProvider> result=predict(net,@{@"mix":mix,@"spectrum":spec},&err);
                MLMultiArray *wave=[result featureValueForName:@"wave"].multiArrayValue;
                MLMultiArray *bins=[result featureValueForName:@"bins"].multiArrayValue;
                if(wave.count!=2*L||bins.count!=4*K*T||wave.dataType!=MLMultiArrayDataTypeFloat32||bins.dataType!=MLMultiArrayDataTypeFloat32){
                    NSLog(@"Separation failed %@",err);return 6;
                }
                m.frameLength=v.frameLength=written;
                memset(v.floatChannelData[0],0,written*sizeof(float));
                for(int c=0;c<2;c++){
                    float *signal=m.floatChannelData[c];
                    for(int i=0;i<L;i++)signal[i]=((float*)wave.dataPointer)[wave.strides[1].intValue*c+wave.strides[2].intValue*i];
                    reconstruct(w,fft,signal,bins,c);
                    for(int i=0;i<len;i++){
                        float vocal=signal[i]*scale+mean;
                        if(!isfinite(vocal))return 7;
                        if(start && i<Over)vocal=w->history[c][i]+(vocal-w->history[c][i])*i/Over;
                        if(i>=written)w->history[c][i-written]=vocal;
                        else {
                            signal[i]=src[(start+i)*2+c]-vocal;
                            v.floatChannelData[0][i]+=.5f*vocal;
                        }
                    }
                }
                if(![music writeFromBuffer:m error:&err]||![voice writeFromBuffer:v error:&err])return 8;
                if(progress)progress(start+written,frames);
                if(start+written==frames)break;
            }
        } @finally {vDSP_destroy_fftsetup(fft);}
        return 0;
    }
}

int GLSpeech(const char *base,const char *input,const char *output,GLProgress progress,int hebrew){
    @autoreleasepool {
        NSError *err=nil;
        const int width=hebrew?32:29;
        MLModel *net=model(hebrew?@"Hebrew":@"Speech",base,&err);
        NSData *raw=[NSData dataWithContentsOfURL:url(input) options:NSDataReadingMappedAlways error:&err];
        if(!net||!raw)return 1;
        const short *src=raw.bytes;
        int total=(int)raw.length/2;
        NSMutableData *emissions=[NSMutableData data];
        // Retain the central eight seconds to exclude padding at chunk edges.
        for(int start=0;start<total;start+=128000) @autoreleasepool {
            MLMultiArray *in=tensor(@[@1,@160000]);
            if(!in)return 2;
            float *x=in.dataPointer;
            for(int i=0;i<160000;i++){
                int n=start+i-16000;
                x[i]=n>=0&&n<total?src[n]/32768.f:0;
            }
            // Match XLS-R feature extraction, excluding zero padding from statistics.
            if(hebrew){
                int lo=MAX(0,16000-start),hi=MIN(160000,total-start+16000);
                double sum=0,squares=0;
                for(int j=lo;j<hi;j++){sum+=x[j];squares+=(double)x[j]*x[j];}
                double mean=sum/(hi-lo),scale=1/sqrt(MAX(0,squares/(hi-lo)-mean*mean)+1e-7);
                for(int j=lo;j<hi;j++)x[j]=(x[j]-mean)*scale;
            }
            id<MLFeatureProvider> result=predict(net,@{@"speech":in},&err);
            MLMultiArray *scores=[result featureValueForName:@"logits"].multiArrayValue;
            if(scores.count!=499*width||scores.dataType!=MLMultiArrayDataTypeFloat32)return 3;
            float *logits=scores.dataPointer;
            for(int i=0;i<400 && start+i*320<total;i++){
                float row[width];
                for(int k=0;k<width;k++){
                    row[k]=logits[(i+50)*scores.strides[1].intValue+k*scores.strides[2].intValue];
                    if(!isfinite(row[k]))return 4;
                }
                [emissions appendBytes:row length:sizeof row];
            }
            if(progress)progress(MIN(total,start+128000),total);
        }
        return [emissions writeToURL:url(output) atomically:YES]?0:5;
    }
}
