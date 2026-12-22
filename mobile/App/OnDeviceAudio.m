// Offline Spleeter two-stem separation and speech alignment.
#import <CoreML/CoreML.h>
#import <Accelerate/Accelerate.h>
#import <AVFoundation/AVFoundation.h>
#import <AudioToolbox/AudioToolbox.h>

enum { F=4096, K=2048, T=512, Hop=1024, L=T*Hop };
static NSURL *url(const char *path){return [NSURL fileURLWithPath:@(path)];}
static MLModel *model(NSString *name,const char *base,NSError **error){
    NSURL *dir=base?url(base):NSBundle.mainBundle.resourceURL;
    MLModelConfiguration *config=[MLModelConfiguration new];
    config.computeUnits=base ? MLComputeUnitsCPUOnly : MLComputeUnitsCPUAndGPU;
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
    float win[F], post[F/2], x[F];
    float real[2][K], imag[2][K], energy[K];
    float stems[2][2][L+F+2048], output[2][L+4096];
} Filter;

static DSPSplitComplex spectrum(Filter *w,FFTSetup fft,int c,int bits){
    DSPSplitComplex z={w->real[c],w->imag[c]};
    vDSP_ctoz((DSPComplex*)w->x,2,&z,1,1<<(bits-1));
    vDSP_fft_zrip(fft,&z,1,bits,FFT_FORWARD);
    return z;
}
static void synth(Filter *w,FFTSetup fft,int c,int bits,float *dest){
    DSPSplitComplex z={w->real[c],w->imag[c]};
    int size=1<<bits;
    vDSP_fft_zrip(fft,&z,1,bits,FFT_INVERSE);
    vDSP_ztoc(&z,1,(DSPComplex*)w->x,2,size/2);
    const float *window=bits==12?w->win:w->post;
    for(int i=0;i<size;i++)dest[i]+=w->x[i]*window[i]/(3*size);
}

// Four overlapping Hann windows. Keep 2048 samples between batches so
// the playback-only mask never sees a seam or changes the vocal stem.
static void moderate(Filter *w,FFTSetup fft,int length){
    for(int i=0;i<length;i+=512){
        memset(w->energy,0,sizeof w->energy);
        for(int stem=0;stem<2;stem++){
            for(int c=0;c<2;c++){
                vDSP_vmul(&w->stems[stem][c][i],1,w->post,1,w->x,1,2048);
                DSPSplitComplex z=spectrum(w,fft,c,11);
                w->energy[0]+=fabsf(z.realp[0]);
                for(int k=1;k<1024;k++)w->energy[k]+=hypotf(z.realp[k],z.imagp[k]);
            }
            if(!stem)for(int k=0;k<1024;k++)w->energy[1024+k]=w->energy[k];
        }
        for(int k=0;k<1024;k++){
            float gain=1-.30f*powf(w->energy[1024+k]/(w->energy[k]+2e-7f),2.5f);
            for(int c=0;c<2;c++){
                w->real[c][k]*=gain;
                if(k)w->imag[c][k]*=gain;
            }
        }
        for(int c=0;c<2;c++)synth(w,fft,c,11,&w->output[c][i]);
    }
}
typedef void (*GLProgress)(int,int);
int GLSeparate(const char *base,const char *input,const char *backing,const char *vocals,const char *soloPath,GLProgress progress){
    @autoreleasepool {
        NSError *err=nil;
        MLModel *net=model(@"Spleeter",base,&err);
        if(!net){NSLog(@"%@",err);return 1;}
        NSData *raw=[NSData dataWithContentsOfURL:url(input) options:NSDataReadingMappedAlways error:&err];
        const float *src=raw.bytes;
        int frames=(int)(raw.length/8);
        if(!frames || frames>901*44100)return 2;
        AVAudioFile *music=[[AVAudioFile alloc] initForWriting:url(backing) settings:
            @{AVFormatIDKey:@(kAudioFormatMPEG4AAC),AVSampleRateKey:@44100,AVNumberOfChannelsKey:@2,AVEncoderBitRateKey:@192000} error:&err];
        AVAudioFormat *mono=[[AVAudioFormat alloc] initStandardFormatWithSampleRate:44100 channels:1];
        AVAudioFile *voice=[[AVAudioFile alloc] initForWriting:url(vocals) settings:mono.settings error:&err];
        AVAudioFile *solo=[[AVAudioFile alloc] initForWriting:url(soloPath) settings:
            @{AVFormatIDKey:@(kAudioFormatMPEG4AAC),AVSampleRateKey:@44100,AVNumberOfChannelsKey:@2,AVEncoderBitRateKey:@192000} error:&err];
        if(!voice||!music||!solo)return 3;
        AVAudioPCMBuffer *m=[[AVAudioPCMBuffer alloc] initWithPCMFormat:music.processingFormat frameCapacity:L+2048];
        AVAudioPCMBuffer *v=[[AVAudioPCMBuffer alloc] initWithPCMFormat:voice.processingFormat frameCapacity:L+2048];
        NSMutableData *storage=[NSMutableData dataWithLength:sizeof(Filter)];
        Filter *w=storage.mutableBytes;
        for(int i=0;i<F;i++)w->win[i]=.5f-.5f*cosf(2*M_PI*i/F);
        FFTSetup fft=vDSP_create_fftsetup(12,kFFTRadix2);
        if(!fft)return 4;
        for(int i=0;i<2048;i++)w->post[i]=.5f-.5f*cosf(2*M_PI*i/2047);
        @try {
            for(int start=0;start<frames;start+=L) @autoreleasepool {
                int len=MIN(L,frames-start);
                MLMultiArray *spec=tensor(@[@1,@2,@(T),@1024]);
                if(!spec)return 5;
                float *mag=spec.dataPointer;
                for(int t=0;t<T;t++)for(int c=0;c<2;c++){
                    int offset=start+t*Hop;
                    for(int i=0;i<F;i++)w->x[i]=offset+i<frames?src[2*(offset+i)+c]*w->win[i]:0;
                    DSPSplitComplex z=spectrum(w,fft,c,12);
                    z.imagp[0]=0;
                    for(int k=0;k<1024;k++)mag[(c*T+t)*1024+k]=.5f*hypotf(z.realp[k],z.imagp[k]);
                }
                id<MLFeatureProvider> result=predict(net,@{@"magnitude":spec},&err);
                MLMultiArray *masks=[result featureValueForName:@"masks"].multiArrayValue;
                if(masks.count!=4*T*1024||masks.dataType!=MLMultiArrayDataTypeFloat32)return 6;
                float *mask=masks.dataPointer;
                int sc=masks.strides[1].intValue,st=masks.strides[2].intValue,sf=masks.strides[3].intValue;
                for(int t=0;t<T && t*Hop<len;t++)for(int c=0;c<2;c++){
                    int offset=start+t*Hop;
                    for(int i=0;i<F;i++)w->x[i]=offset+i<frames?src[2*(offset+i)+c]*w->win[i]:0;
                    DSPSplitComplex z=spectrum(w,fft,0,12);
                    z.imagp[0]=0;
                    for(int k=0;k<K;k++){
                        float ratio=0;
                        if(k<1024){
                            int index=c*sc+t*st+k*sf;
                            float amplitude=mag[(c*T+t)*1024+k];
                            float a=mask[index]*amplitude,b=mask[index+2*sc]*amplitude;
                            ratio=(a*a+5e-11f)/(a*a+b*b+1e-10f);
                            if(!isfinite(ratio))return 7;
                        }else z.realp[k]=z.imagp[k]=0;
                        w->real[1][k]=z.realp[k]*(1-ratio);
                        w->imag[1][k]=z.imagp[k]*(1-ratio);
                        z.realp[k]*=ratio;z.imagp[k]*=ratio;
                    }
                    for(int s=0;s<2;s++)synth(w,fft,s,12,&w->stems[s][c][2048+t*Hop]);
                }
                // Save the stereo vocal estimate before backing-only processing.
                // The mono lossless analysis stream stays independent of AAC.
                m.frameLength=len;
                for(int c=0;c<2;c++)
                    memcpy(m.floatChannelData[c],w->stems[0][c]+2048,len*sizeof(float));
                if(![solo writeFromBuffer:m error:&err])return 8;
                v.frameLength=len;
                for(int i=0;i<len;i++)v.floatChannelData[0][i]=.5f*(w->stems[0][0][2048+i]+w->stems[0][1][2048+i]);
                if(![voice writeFromBuffer:v error:&err])return 8;
                BOOL last=start+len==frames;
                if(last)for(int s=0;s<2;s++)for(int c=0;c<2;c++)
                    memset(w->stems[s][c]+2048+len,0,F*sizeof(float));
                int skip=start?0:2048, count=len+(last?2048:0);
                moderate(w,fft,count);
                m.frameLength=count-skip;
                for(int c=0;c<2;c++){
                    memcpy(m.floatChannelData[c],w->output[c]+skip,m.frameLength*sizeof(float));
                    if(!last){
                        memmove(w->output[c],w->output[c]+L,2048*sizeof(float));
                        memset(w->output[c]+2048,0,(L+2048)*sizeof(float));
                        for(int s=0;s<2;s++){
                            float *buf=w->stems[s][c];
                            memmove(buf,buf+L,(F+2048)*sizeof(float));
                            memset(buf+F+2048,0,L*sizeof(float));
                        }
                    }
                }
                if(![music writeFromBuffer:m error:&err])return 8;
                if(progress)progress(start+len,frames);
            }
        } @finally {vDSP_destroy_fftsetup(fft);}
        return 0;
    }
}

int GLSpeech(const char *base,const char *input,const char *output,GLProgress progress,const char *alphabet){
    @autoreleasepool {
        NSError *err=nil;
        NSString *letters=alphabet ? @(alphabet) : nil;
        BOOL omni=letters.length>0;
        int width=omni?(int)letters.length+1:29;
        if(width>512)return 1;
        NSInteger ids[512]={0};
        if(omni){
            NSURL *dir=base?url(base):NSBundle.mainBundle.resourceURL;
            NSData *data=[NSData dataWithContentsOfURL:[dir URLByAppendingPathComponent:@"omni-vocabulary.json"]];
            NSArray *vocab=data?[NSJSONSerialization JSONObjectWithData:data options:0 error:&err]:nil;
            if(vocab.count!=9812)return 1;
            for(int k=0;k<width-1;k++){
                NSString *ch=k?[letters substringWithRange:NSMakeRange(k,1)]:@" ";
                NSUInteger idx=[vocab indexOfObject:ch];
                if(idx==NSNotFound)return 6;
                ids[k]=idx;
            }
            // Omni CTC uses token zero for blank. Project on device to keep
            // only one frame per 20 ms and the alphabet required by the lyrics.
        }
        MLModel *net=model(omni?@"OmniASR_CTC_300M_int8":@"Speech",base,&err);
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
            // Match Omnilingual feature extraction, excluding zero padding from statistics.
            if(omni){
                int lo=MAX(0,16000-start),hi=MIN(160000,total-start+16000);
                double sum=0,squares=0;
                for(int j=lo;j<hi;j++){sum+=x[j];squares+=(double)x[j]*x[j];}
                double mean=sum/(hi-lo),scale=1/sqrt(MAX(0,squares/(hi-lo)-mean*mean)+1e-7);
                for(int j=lo;j<hi;j++)x[j]=(x[j]-mean)*scale;
            }
            if(omni){
                MLMultiArray *half=[[MLMultiArray alloc] initWithShape:in.shape dataType:MLMultiArrayDataTypeFloat16 error:&err];
                if(!half)return 2;
                vImage_Buffer a={x,1,160000,640000},b={half.dataPointer,1,160000,320000};
                if(vImageConvert_PlanarFtoPlanar16F(&a,&b,0))return 2;
                in=half;
            }
            id<MLFeatureProvider> result=predict(net,@{(omni?@"audio":@"speech"):in},&err);
            MLMultiArray *scores=[result featureValueForName:@"logits"].multiArrayValue;
            if(scores.shape.count!=3 || scores.shape[1].intValue<450 ||
               scores.shape[2].intValue!=(omni?9812:29) ||
               scores.dataType!=(omni?MLMultiArrayDataTypeFloat16:MLMultiArrayDataTypeFloat32))return 3;
            float *logits=scores.dataPointer;
            __fp16 *half=scores.dataPointer;
            for(int i=0;i<400 && start+i*320<total;i++){
                float row[width];
                for(int k=0;k<width;k++){
                    int ix=(i+50)*scores.strides[1].intValue+(omni?ids[k]:k)*scores.strides[2].intValue;
                    row[k]=omni?(float)half[ix]:logits[ix];
                    if(!isfinite(row[k]))return 4;
                }
                [emissions appendBytes:row length:sizeof row];
            }
            if(progress)progress(MIN(total,start+128000),total);
        }
        return [emissions writeToURL:url(output) atomically:YES]?0:5;
    }
}
