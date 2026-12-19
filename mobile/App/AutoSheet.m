// Included by SongProcessing.m. Core Text keeps the PDF searchable and shapes
// Hebrew text independently of the left-to-right chord labels.
#import <CoreText/CoreText.h>

static CTLineRef GLLine(NSString *text, CGFloat size, BOOL bold){
    CTFontRef font=CTFontCreateWithName(bold?CFSTR("Helvetica-Bold"):CFSTR("Helvetica"),size,NULL);
    NSAttributedString *s=[[NSAttributedString alloc] initWithString:text attributes:
        @{(__bridge NSString *)kCTFontAttributeName:(__bridge id)font,
          (__bridge NSString *)kCTForegroundColorFromContextAttributeName:@YES}];
    CFRelease(font);
    return CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)s);
}

double GLTextWidth(const char *text,double size,int bold){
    @autoreleasepool {
        CTLineRef line=GLLine(@(text),size,bold);
        double width=CTLineGetTypographicBounds(line,NULL,NULL,NULL);
        CFRelease(line);
        return width;
    }
}

int GLWriteSheet(const char *plan,const char *path){
    @autoreleasepool {
        NSArray *pages=[NSJSONSerialization JSONObjectWithData:[NSData dataWithContentsOfFile:@(plan)] options:0 error:nil];
        if(!pages.count)return 1;
        CGRect rect=CGRectMake(0,0,595,842);
        NSURL *url=[NSURL fileURLWithPath:@(path)];
        CGContextRef ctx=CGPDFContextCreateWithURL((__bridge CFURLRef)url,&rect,NULL);
        if(!ctx)return 2;
        for(NSArray *page in pages) @autoreleasepool {
            CGPDFContextBeginPage(ctx,NULL);
            for(NSDictionary *item in page) {
                CTLineRef line=GLLine(item[@"text"],[item[@"size"] doubleValue],[item[@"bold"] boolValue]);
                CGFloat width=MAX(1,CTLineGetTypographicBounds(line,NULL,NULL,NULL));
                CGFloat scale=MIN(1,[item[@"width"] doubleValue]/width);
                CGContextSetTextMatrix(ctx,CGAffineTransformMakeScale(scale,1));
                CGContextSetTextPosition(ctx,[item[@"x"] doubleValue],842-[item[@"baseline"] doubleValue]);
                if ([item[@"chord"] boolValue])
                    CGContextSetRGBFillColor(ctx,23./255,105./255,170./255,1);
                else CGContextSetRGBFillColor(ctx,0,0,0,1);
                CTLineDraw(line,ctx);
                CFRelease(line);
            }
            CGPDFContextEndPage(ctx);
        }
        CGPDFContextClose(ctx);
        CGContextRelease(ctx);
        PDFDocument *doc=[[PDFDocument alloc] initWithURL:url];
        return doc.pageCount==pages.count?0:3;
    }
}
