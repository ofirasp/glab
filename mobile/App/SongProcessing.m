// Shared offline import engine. Only the unpublished staging directory is writable.
#import <AVFoundation/AVFoundation.h>
#import <Accelerate/Accelerate.h>
#import <PDFKit/PDFKit.h>
#import "AutoSheet.m"

enum { N=4096, H=N/2, States=24 };
typedef struct { float pitch[12], onset, voice; } Feature;
typedef struct {
    float signal[2][N], tail[2][H], window[N], history[H], previous[H];
    float real[2][H], imag[2][H], scratch[N];
} Work;

// Square-root Hann analysis/synthesis with 50% overlap. Attenuate coherent
// center energy in the vocal band. Retain bass, transients and persistent tones.
static void frame(Work *w, FFTSetup fft, int channels, double rate, Feature *f,
                  AVAudioPCMBuffer *out) {
    DSPSplitComplex z[2];
    for(int c=0;c<channels;c++){
        z[c]=(DSPSplitComplex){w->real[c],w->imag[c]};
        vDSP_vmul(w->signal[c],1,w->window,1,w->scratch,1,N);
        vDSP_ctoz((DSPComplex *)w->scratch,2,&z[c],1,H);
        vDSP_fft_zrip(fft,&z[c],1,12,FFT_FORWARD);
    }
    for(int i=1;i<H;i++){
        float hz=i*rate/N;
        if(hz>9500) break;
        float a=w->real[0][i], b=w->imag[0][i];
        float x=w->real[channels-1][i], y=w->imag[channels-1][i];
        float power=a*a+b*b+x*x+y*y, mag=sqrtf(power);
        float center=fmaxf(0,2*(a*x+b*y)/(power+1e-9f));
        float attack=fmaxf(0,mag-w->previous[i]);
        f->onset+=attack;
        w->previous[i]=mag;
        if(hz>=65 && hz<1300){
            float note=69+12*log2f(hz/440);
            int k=lroundf(note);
            f->pitch[k%12]+=mag*(1-fabsf(note-k));
        }
        float band=fminf(1,fminf((hz-95)/100,(9500-hz)/3500));
        float residual=fmaxf(0,mag-w->history[i]);
        w->history[i]+=.045f*(mag-w->history[i]);
        if(band<=0) continue;
        float weight=band*center*center;
        f->voice+=weight*residual;
        float floorCut=channels==2?.78f:.35f;
        float gain=1-weight*(floorCut+(.94f-floorCut)*residual/(mag+.00001f))*(1-.6f*attack/(mag+.00001f));
        for(int c=0;c<channels;c++){w->real[c][i]*=gain;w->imag[c][i]*=gain;}
    }
    if(!out)return;
    for(int c=0;c<channels;c++){
        vDSP_fft_zrip(fft,&z[c],1,12,FFT_INVERSE);
        vDSP_ztoc(&z[c],1,(DSPComplex *)w->scratch,2,H);
        for(int i=0;i<H;i++){
            out.floatChannelData[c][i]=w->tail[c][i]+w->scratch[i]*w->window[i]/(2*N);
            w->tail[c][i]=w->scratch[i+H]*w->window[i+H]/(2*N);
        }
    }
}

static NSData *audio(NSURL *dir, NSMutableDictionary *song, double *step, NSError **err){
    AVAudioFile *src=[[AVAudioFile alloc] initForReading:[dir URLByAppendingPathComponent:song[@"audioFile"]] error:err];
    if(!src)return nil;
    AVAudioFormat *fmt=src.processingFormat;
    int ch=fmt.channelCount;
    if(ch<1||ch>2||fmt.sampleRate<8000)return nil;
    *step=H/fmt.sampleRate;
    AVAudioFile *dst=nil;
    if(!song[@"backingFile"]){
        NSDictionary *settings=@{AVFormatIDKey:@(kAudioFormatMPEG4AAC),AVSampleRateKey:@(fmt.sampleRate),
            AVNumberOfChannelsKey:@(ch),AVEncoderBitRateKey:@(ch==2?160000:80000)};
        dst=[[AVAudioFile alloc] initForWriting:[dir URLByAppendingPathComponent:@"backing.m4a"] settings:settings error:err];
        if(!dst)return nil;
        song[@"backingFile"]=@"backing.m4a";
        song[@"backingDuration"]=song[@"duration"];
        song[@"backingMethod"]=@"spectral-reduction";
    }
    AVAudioPCMBuffer *input=[[AVAudioPCMBuffer alloc] initWithPCMFormat:fmt frameCapacity:H];
    AVAudioPCMBuffer *output=dst?[[AVAudioPCMBuffer alloc] initWithPCMFormat:fmt frameCapacity:H]:nil;
    NSMutableData *data=[NSMutableData data];
    NSMutableData *storage=[NSMutableData dataWithLength:sizeof(Work)];
    Work *w=storage.mutableBytes;
    FFTSetup fft=vDSP_create_fftsetup(12,kFFTRadix2);
    if(!fft)return nil;
    for(int i=0;i<N;i++)w->window[i]=sinf(M_PI*(i+.5)/N);
    unsigned last=0;
    @try {
        while(1) @autoreleasepool {
            input.frameLength=0;
            if(![src readIntoBuffer:input frameCount:H error:err] && *err)return nil;
            unsigned count=input.frameLength;
            for(int c=0;c<ch;c++){
                memcpy(w->signal[c],w->signal[c]+H,H*sizeof(float));
                memcpy(w->signal[c]+H,input.floatChannelData[c],count*sizeof(float));
                memset(w->signal[c]+H+count,0,(H-count)*sizeof(float));
            }
            Feature f={0};
            frame(w,fft,ch,fmt.sampleRate,&f,output);
            if(last){
                [data appendBytes:&f length:sizeof f];
                output.frameLength=last;
                if(dst && ![dst writeFromBuffer:output error:err])return nil;
            }
            if(!count)break;
            last=count;
        }
    } @finally {vDSP_destroy_fftsetup(fft);}
    return data.length?data:nil;
}

// Onset autocorrelation, then a smoothed major/minor triad path.
static void chords(NSMutableDictionary *song,const Feature *f,int n,double dt){
    double best=0;
    int lag=0;
    for(int k=MAX(1,round(.35/dt));k*3<n && k*dt<=1.05;k++){
        double score=0;
        for(int j=k;j<n;j++)score+=f[j].onset*f[j-k].onset;
        if(score>best){best=score;lag=k;}
    }
    if(lag)song[@"rhythm"]=@{@"bpm":@(round(60/(lag*dt))),@"meter":@"4/4"};
    int width=MAX(1,round(.32/dt)), blocks=(n+width-1)/width;
    NSMutableData *trace=[NSMutableData dataWithLength:blocks*States];
    unsigned char *prev=trace.mutableBytes;
    float scores[States]={0};
    int winner=0;
    BOOL pitched=NO;
    for(int j=0;j<blocks;j++){
        float p[12]={0},sum=0,next[States];
        for(int i=j*width;i<MIN(n,(j+1)*width);i++)
            for(int k=0;k<12;k++){p[k]+=f[i].pitch[k];sum+=f[i].pitch[k];}
        if(sum>1)pitched=YES;
        for(int s=0;s<States;s++){
            int r=s%12;
            int from=scores[s]>=scores[winner]-.22?s:winner;
            prev[j*States+s]=from;
            next[s]=scores[from]-(s!=from?.22:0)+
                (p[r]+p[(r+(s<12?4:3))%12]+p[(r+7)%12])/(sum+.001);
        }
        memcpy(scores,next,sizeof scores);
        for(int s=0;s<States;s++)if(scores[s]>scores[winner])winner=s;
    }
    NSArray *names=@[@"C",@"C#",@"D",@"Eb",@"E",@"F",@"F#",@"G",@"Ab",@"A",@"Bb",@"B"];
    NSMutableArray *changes=[NSMutableArray array];
    for(int j=blocks-1;j>=0 && pitched;j--){
        int from=prev[j*States+winner];
        if(!j||from!=winner){
            NSString *name=[names[winner%12] stringByAppendingString:winner>=12?@"m":@""];
            [changes addObject:@{@"name":name,@"time":@(j*width*dt)}];
        }
        winner=from;
    }
    song[@"chordAnalysis"]=@{@"changes":changes.reverseObjectEnumerator.allObjects,@"shift":@0};
}

static NSArray *lines(NSString *text){
    NSMutableArray *result=[NSMutableArray array];
    NSCharacterSet *space=NSCharacterSet.whitespaceAndNewlineCharacterSet;
    for(NSString *line in [text componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet]){
        NSString *s=[line stringByTrimmingCharactersInSet:space];
        if(s.length && ![s hasPrefix:@"["])[result addObject:s];
    }
    return result;
}

static NSArray *sheetRows(NSURL *url, NSMutableArray *positions, NSMutableArray *hebrew){
    if(![NSFileManager.defaultManager fileExistsAtPath:url.path])return @[];
    PDFDocument *pdf=[[PDFDocument alloc] initWithURL:url];
    NSMutableArray *rows=[NSMutableArray array];
    NSString *token=@"[A-G][#b]?(?:maj|min|m|dim|sus|add|aug)?[0-9]*(?:/[A-G][#b]?)?";
    NSRegularExpression *chord=[NSRegularExpression regularExpressionWithPattern:
        [NSString stringWithFormat:@"^(?:%@)(?:[ |\\t]+%@)*[ |]*$",token,token] options:0 error:nil];
    NSRegularExpression *word=[NSRegularExpression regularExpressionWithPattern:token options:0 error:nil];
    for(NSUInteger i=0;i<pdf.pageCount;i++) @autoreleasepool {
        PDFPage *page=[pdf pageAtIndex:i];
        CGRect rect=[page boundsForBox:kPDFDisplayBoxCropBox];
        NSMutableArray *hits=[NSMutableArray array];
        [positions addObject:@{@"number":@(i+1),@"chords":hits}];
        NSString *pageText=page.string?:@"";
        NSUInteger offset=0;
        NSUInteger start=rows.count;
        double anchor=NAN;
        for(PDFSelection *sel in [page selectionForRect:rect].selectionsByLine){
            NSString *s=[sel.string stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
            if(!s.length)continue;
            NSRange range=[pageText rangeOfString:s options:0 range:NSMakeRange(offset,pageText.length-offset)];
            if(range.location!=NSNotFound)offset=NSMaxRange(range);
            if([chord firstMatchInString:s options:0 range:NSMakeRange(0,s.length)]){
                anchor=CGRectGetMidY([sel boundsForPage:page]);
                if(range.location==NSNotFound || CGRectIsEmpty(rect))continue;
                for(NSTextCheckingResult *match in [word matchesInString:s options:0 range:NSMakeRange(0,s.length)]){
                    NSRange r=match.range;
                    PDFSelection *part=[page selectionForRange:NSMakeRange(range.location+r.location,r.length)];
                    CGRect box=[part boundsForPage:page];
                    if(CGRectIsEmpty(box) || !CGRectIntersectsRect(rect,box))continue;
                    [hits addObject:@{@"name":[s substringWithRange:r],
                        @"x":@((box.origin.x-rect.origin.x)/rect.size.width),
                        @"y":@((i+(CGRectGetMaxY(rect)-CGRectGetMaxY(box))/rect.size.height)/pdf.pageCount),
                        @"width":@(box.size.width/rect.size.width),
                        @"height":@(box.size.height/rect.size.height/pdf.pageCount)}];
                }
                continue;
            }
            if(hebrew && isfinite(anchor)){
                CGRect bounds=[sel boundsForPage:page];
                double gap=anchor-CGRectGetMidY(bounds);
                if(gap<0 || gap>MAX(50,3*bounds.size.height))anchor=NAN;
                else if([s rangeOfString:@"[א-ת]" options:NSRegularExpressionSearch].location!=NSNotFound){
                    // Some PDFs store glyphs in visual order. Use their actual x coordinates.
                    NSRange first=[s rangeOfString:@"[א-ת]" options:NSRegularExpressionSearch];
                    NSRange last=[s rangeOfString:@"[א-ת]" options:NSRegularExpressionSearch|NSBackwardsSearch];
                    if(range.location!=NSNotFound && last.location!=NSNotFound &&
                       CGRectGetMidX([page characterBoundsAtIndex:range.location+first.location]) <
                       CGRectGetMidX([page characterBoundsAtIndex:range.location+last.location])){
                        NSMutableString *rtl=[NSMutableString string];
                        [s enumerateSubstringsInRange:NSMakeRange(0,s.length) options:NSStringEnumerationByComposedCharacterSequences|NSStringEnumerationReverse usingBlock:^(NSString *part, NSRange a, NSRange b, BOOL *stop){[rtl appendString:part];}];
                        s=rtl;
                    }
                    if([s rangeOfString:@"^(פתיחה|מעבר|פזמון|בית|סיום|סולו)(:|$)" options:NSRegularExpressionSearch].location==NSNotFound){
                        [hebrew addObject:s];
                        anchor=CGRectGetMidY(bounds);
                    }else anchor=NAN;
                }
            }
            double y=(CGRectGetMaxY(rect)-CGRectGetMidY([sel boundsForPage:page]))/MAX(1,rect.size.height);
            if(isfinite(y))[rows addObject:@{@"page":@(i+1),@"position":@(MIN(1,MAX(0,y))),@"text":s}];
        }
        if(start==rows.count)[rows addObject:@{@"page":@(i+1),@"position":@0,@"text":@""}];
    }
    return rows;
}

// Allocate text by accumulated vocal-band activity, snapping boundaries to
// nearby quiet frames. These are estimates, not speech recognition.
static NSArray *timed(NSArray *text,const Feature *f,int n,double dt){
    if(!text.count)return @[];
    NSMutableData *buffer=[NSMutableData dataWithLength:(n+1)*sizeof(double)];
    double *mass=buffer.mutableBytes,total=0,used=0;
    for(int i=0;i<n;i++)mass[i+1]=mass[i]+sqrt(f[i].voice);
    if(!mass[n])for(int i=1;i<=n;i++)mass[i]=i;
    for(NSString *s in text) total+=MAX(5,s.length);
    NSMutableArray *result=[NSMutableArray array];
    int pos=0,last=-1;
    for(NSString *s in text){
        while(pos<n-1 && mass[pos+1]<=mass[n]*used/total)pos++;
        int pick=MAX(pos,last+1);
        pick=MIN(n-1,pick);
        for(int j=MAX(last+1,pos-(int)(.55/dt));j<MIN(n,pos+(int)(.55/dt));j++){
            if(f[j].voice*(1+abs(j-pos)*dt)<f[pick].voice)pick=j;
        }
        last=pick;
        [result addObject:@{@"text":s,@"time":@(pick*dt)}];
        used+=MAX(5,s.length);
    }
    return result;
}

static NSArray *cues(NSArray *rows,NSArray *lyrics,const Feature *f,int n,double dt){
    NSArray *fallback=timed([rows valueForKey:@"text"],f,n,dt);
    NSMutableArray *out=[NSMutableArray array];
    NSUInteger cursor=0;
    double last=0;
    for(NSDictionary *row in rows){
        NSString *s=row[@"text"];
        double time=[fallback[out.count][@"time"] doubleValue];
        for(NSUInteger j=cursor;s.length && j<MIN(cursor+12,lyrics.count);j++){
            if([s caseInsensitiveCompare:lyrics[j][@"text"]]==NSOrderedSame){
                time=[lyrics[j][@"time"] doubleValue];cursor=j+1;break;
            }
        }
        last=MAX(last,time);
        [out addObject:@{@"page":row[@"page"],@"position":row[@"position"],@"time":@(last)}];
    }
    return out;
}

int GLAnalyze(const char *path){
    @autoreleasepool {
        @try {
            NSURL *dir=[NSURL fileURLWithPath:@(path) isDirectory:YES];
            NSURL *file=[dir URLByAppendingPathComponent:@"song.json"];
            NSError *error=nil;
            NSMutableDictionary *song=[NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfURL:file]
                options:NSJSONReadingMutableContainers error:&error];
            if(!song)return 1;
            for(NSString *field in @[@"audioFile",@"pdfFile",@"backingFile"]){
                NSString *name=song[field];
                if(!name || name==(id)NSNull.null){[song removeObjectForKey:field];continue;}
                if(![name isKindOfClass:NSString.class] || !name.length ||
                    ![name.lastPathComponent isEqual:name] || [name hasPrefix:@"."] ||
                    ![NSFileManager.defaultManager fileExistsAtPath:[dir URLByAppendingPathComponent:name].path])return 1;
            }
            if(!song[@"audioFile"])return 1;
            if([song[@"backingMethod"] isEqual:@"spectral-reduction"] &&
               [song[@"backingFile"] isEqual:@"backing.m4a"]){
                [song removeObjectForKey:@"backingFile"];
            }
            if(!song[@"backingFile"] && [song[@"audioFile"] isEqual:@"backing.m4a"])return 1;
            double dt=0;
            NSData *data=audio(dir,song,&dt,&error);
            if(!data){NSLog(@"Import audio error %@",error);return 2;}
            const Feature *f=data.bytes;
            int n=(int)(data.length/sizeof(Feature));
            chords(song,f,n,dt);
            NSMutableArray *positions=[NSMutableArray array],*alternate=[NSMutableArray array];
            NSArray *main=sheetRows([dir URLByAppendingPathComponent:song[@"pdfFile"]?:@"chords.pdf"],positions,nil);
            NSArray *simple=sheetRows([dir URLByAppendingPathComponent:@"simple.pdf"],alternate,nil);
            if(positions.count)song[@"sheetPositions"]=positions;
            if(alternate.count)song[@"simplePositions"]=alternate;
            NSString *supplied=[NSString stringWithContentsOfURL:[dir URLByAppendingPathComponent:@"lyrics.txt"]
                encoding:NSUTF8StringEncoding error:nil];
            NSArray *text=lines(supplied);
            if(!text.count)text=lines([[main valueForKey:@"text"] componentsJoinedByString:@"\n"]);
            NSArray *lyrics=timed(text,f,n,dt);
            song[@"timedLyrics"]=lyrics;
            if(simple.count)song[@"simpleChordAnalysis"]=song[@"chordAnalysis"];
            song[@"cues"]=cues(main,lyrics,f,n,dt);
            if(simple.count)song[@"simpleCues"]=cues(simple,lyrics,f,n,dt);
            NSData *json=[NSJSONSerialization dataWithJSONObject:song options:0 error:&error];
            unsigned long long size=json.length;
            for(NSURL *url in [NSFileManager.defaultManager contentsOfDirectoryAtURL:dir includingPropertiesForKeys:nil options:0 error:nil]){
                if([url.lastPathComponent isEqualToString:@"song.json"])continue;
                NSNumber *bytes=nil;
                if(![url getResourceValue:&bytes forKey:NSURLFileSizeKey error:&error])return 3;
                size+=bytes.unsignedLongLongValue;
            }
            if(size>512ULL*1024*1024)return 5;
            return [json writeToURL:file options:NSDataWritingAtomic error:&error]?0:3;
        } @catch(NSException *exception){return 4;}
    }
}

// A freshly exported Pi song may have a timeline before anyone has viewed
// the PDF on the Pi. Recover missing geometry without reanalyzing the music.
int GLHebrewLines(const char *path,const char *output){
    @autoreleasepool {
        @try {
            NSMutableArray *lyrics=[NSMutableArray array];
            sheetRows([NSURL fileURLWithPath:@(path)],nil,lyrics);
            return [[lyrics componentsJoinedByString:@"\n"] writeToFile:@(output) atomically:YES encoding:NSUTF8StringEncoding error:nil]?0:1;
        } @catch(NSException *e){return 1;}
    }
}

int GLSheetMap(const char *path,const char *output){
    @autoreleasepool {
        @try {
            NSMutableArray *pages=[NSMutableArray array];
            sheetRows([NSURL fileURLWithPath:@(path)],pages,nil);
            NSData *data=[NSJSONSerialization dataWithJSONObject:pages options:0 error:nil];
            return [data writeToFile:@(output) atomically:YES]?0:1;
        } @catch(NSException *e){return 1;}
    }
}

#if TARGET_OS_IOS
#import "OnDeviceAudio.m"
#endif
