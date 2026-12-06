//==============================================================================
// RasterKick crash demo. This program has a bug on purpose: after about one
// second it crashes the CPU (a JAM). Debug it with F5 and RasterKick offers
// "✨ Why did it crash?", which hands the crash to your AI agent.
//
// Spoiler, for when you want to check the agent's answer: flash_border has no
// rts, so the CPU runs on into the palette table, and RED is $02, which the
// 6510 executes as KIL.
//==============================================================================

.label VIC_RASTER = $d012
.label VIC_BORDER = $d020

BasicUpstart2(start)

start:
    ldy #60                         // about one second on NTSC
next_frame:
    lda #250
!:  cmp VIC_RASTER                  // wait for raster line 250...
    bne !-
!:  cmp VIC_RASTER                  // ...and for it to pass: one count per frame
    beq !-
    dey
    bne next_frame
    jsr flash_border
    rts

// Changes the border colour.
flash_border:
    inc VIC_BORDER

// Colours for a later effect.
palette:
    .byte RED, CYAN, PURPLE, GREEN
