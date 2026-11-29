#import <AppKit/AppKit.h>

static int runningApp(NSString *action, NSString *bundlePath, NSString *identifier) {
    NSURL *target = [NSURL fileURLWithPath:bundlePath isDirectory:YES].URLByResolvingSymlinksInPath.URLByStandardizingPath;
    NSArray *running = [NSRunningApplication runningApplicationsWithBundleIdentifier:identifier];
    NSMutableArray<NSRunningApplication *> *matches = [NSMutableArray array];
    for (NSRunningApplication *candidate in running) {
        NSURL *actual = candidate.bundleURL.URLByResolvingSymlinksInPath.URLByStandardizingPath;
        if (!candidate.terminated && [actual isEqual:target]) [matches addObject:candidate];
    }
    if (!matches.count) return 0;
    if ([action isEqualToString:@"check"]) puts("running");
    else if ([action isEqualToString:@"activate"]) {
        [matches.firstObject activateWithOptions:0];
        puts("activated");
    } else if ([action isEqualToString:@"quit"]) {
        for (NSRunningApplication *candidate in matches) [candidate terminate];
        NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:10];
        while ([deadline timeIntervalSinceNow] > 0) {
            BOOL anyRunning = NO;
            for (NSRunningApplication *candidate in matches) anyRunning |= !candidate.terminated;
            if (!anyRunning) return 0;
            [[NSRunLoop currentRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.1]];
        }
        for (NSRunningApplication *candidate in matches) {
            if (!candidate.terminated) {
                fputs("The current worktree app did not quit.\n", stderr);
                return 1;
            }
        }
    }
    return 0;
}

static void drawText(NSString *text, NSFont *font, CGFloat centerY) {
    NSDictionary *attributes = @{ NSFontAttributeName: font, NSForegroundColorAttributeName: NSColor.whiteColor };
    NSSize size = [text sizeWithAttributes:attributes];
    [text drawAtPoint:NSMakePoint((128 - size.width) / 2, centerY - size.height / 2) withAttributes:attributes];
}

static NSData *iconImage(NSInteger size, NSColor *color, NSString *label) {
    NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc]
        initWithBitmapDataPlanes:NULL pixelsWide:size pixelsHigh:size bitsPerSample:8
        samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace
        bytesPerRow:0 bitsPerPixel:0];
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext *context = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
    NSGraphicsContext.currentContext = context;
    CGContextScaleCTM(context.CGContext, size / 128.0, size / 128.0);
    [color setFill];
    [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(8, 8, 112, 112) xRadius:25 yRadius:25] fill];
    drawText(@"P", [NSFont systemFontOfSize:label.length ? 60 : 76 weight:NSFontWeightBold],
             label.length ? 78 : 64);
    if (label.length) drawText(label, [NSFont monospacedSystemFontOfSize:24 weight:NSFontWeightBold], 34);
    [NSGraphicsContext restoreGraphicsState];
    return [bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
}

static int makeIcons(NSString *directory, NSString *worktree, NSString *label) {
    NSArray *colors = @[ @0x2457A8, @0x24785E, @0x6E3D99, @0xA14F1F, @0x8C3059 ];
    NSUInteger rgb = worktree.length ? [colors[strtoull(worktree.UTF8String, NULL, 16) % colors.count] unsignedIntegerValue] : 0x365B49;
    NSColor *color = [NSColor colorWithSRGBRed:((rgb >> 16) & 255) / 255.0
        green:((rgb >> 8) & 255) / 255.0 blue:(rgb & 255) / 255.0 alpha:1];
    NSError *error;
    if (![NSFileManager.defaultManager createDirectoryAtPath:directory withIntermediateDirectories:YES attributes:nil error:&error]) {
        fprintf(stderr, "%s\n", error.localizedDescription.UTF8String);
        return 1;
    }
    for (NSNumber *dimension in @[@16, @32, @128, @256, @512]) {
        NSInteger size = dimension.integerValue;
        for (NSInteger scale = 1; scale <= 2; ++scale) {
            NSString *name = [NSString stringWithFormat:@"icon_%ldx%ld%@.png", size, size, scale == 2 ? @"@2x" : @""];
            NSString *file = [directory stringByAppendingPathComponent:name];
            if (![iconImage(size * scale, color, label) writeToFile:file options:NSDataWritingAtomic error:&error]) {
                fprintf(stderr, "%s\n", error.localizedDescription.UTF8String);
                return 1;
            }
        }
    }
    return 0;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc >= 2) {
            NSString *action = @(argv[1]);
            if (argc == 4 && [@[@"check", @"activate", @"quit"] containsObject:action]) {
                return runningApp(action, @(argv[2]), @(argv[3]));
            }
            if (argc == 5 && [action isEqualToString:@"icon"]) {
                return makeIcons(@(argv[2]), @(argv[3]), @(argv[4]));
            }
        }
        fputs("Usage: macos-tools {check|activate|quit} bundle bundle-id | icon directory worktree label\n", stderr);
        return 2;
    }
}
