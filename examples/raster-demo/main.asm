//==============================================================================
// RasterKick raster demo: copper bars from a raster interrupt and a bouncing
// ball sprite. RUN/STOP returns to BASIC.
//
// NTSC first (17095 cycles per frame); runs on PAL as well.
//
// A guided tour of what RasterKick does with this file is in ../README.md.
//==============================================================================

#import "lib/c64.asm"
#import "lib/macros.asm"

.const BAR_TOP   = $50              // raster line where the bars start
.const BAR_LINES = bars_end - bars  // one colour per raster line

BasicUpstart2(start)

// Entry point: BasicUpstart2's "10 SYS" jumps here.
start:
    sei
    SetColors(BLACK, BLACK)
    jsr clear_screen
    jsr print_title
    jsr init_sprite
    jsr init_irq
    cli

// One pass per frame, started by the raster interrupt.
main_loop:
    lda frame.ready
    beq main_loop
    lda #0
    sta frame.ready
    jsr cycle_colors
    // .break             // uncomment: the debugger stops here every frame
    jsr move_ball
    jsr check_exit
    jmp main_loop

//------------------------------------------------------------------------------
// Set-up
//------------------------------------------------------------------------------

// Raster interrupt at BAR_TOP, through the KERNAL's IRQ vector.
init_irq:
    lda #$7f
    sta CIA1_ICR                    // no CIA timer interrupts
    sta CIA2_ICR
    lda CIA1_ICR                    // acknowledge any that are pending
    lda CIA2_ICR
    lda #<irq
    sta IRQ_VECTOR
    lda #>irq
    sta IRQ_VECTOR + 1
    lda #BAR_TOP
    sta VIC_RASTER
    lda VIC_CTRL1
    and #%01111111                  // raster line bit 8 = 0
    sta VIC_CTRL1
    lda #%00000001                  // raster interrupt on
    sta VIC_IRQ_ENABLE
    rts

// Fills the screen with spaces, colour light blue.
clear_screen:
    ldx #0
!:  lda #$20                        // space (screen code)
    sta SCREEN, x
    sta SCREEN + $100, x
    sta SCREEN + $200, x
    sta SCREEN + $2e8, x            // the last 256 bytes end at $07e7
    lda #LIGHT_BLUE
    sta COLOR_RAM, x
    sta COLOR_RAM + $100, x
    sta COLOR_RAM + $200, x
    sta COLOR_RAM + $2e8, x
    inx
    bne !-
    rts

// Writes the title and the exit hint (zero-terminated screen-code strings).
print_title:
    ldx #0
!:  lda title, x
    beq !+
    sta SCREEN + 40 * 1 + 12, x     // row 1, column 12: above the bars
    inx
    bne !-
!:  ldx #0
!:  lda hint, x
    beq !+
    sta SCREEN + 40 * 23 + 12, x    // row 23, column 12
    inx
    bne !-
!:  rts

// Sprite 0 shows the ball.
init_sprite:
    lda #ball / 64
    sta SPRITE_PTRS
    lda #WHITE
    sta VIC_SPR0_COLOR
    lda #%00000001
    sta VIC_SPR_ENABLE
    rts

//------------------------------------------------------------------------------
// Per frame
//------------------------------------------------------------------------------

// The raster interrupt: one colour per line, written as each line starts.
// Lines where the VIC-II steals cycles (badlines) shift a little: a fully
// stable raster is the next step for a real demo.
irq:
    ldx #0
!line:
    lda bars, x
    WaitNextLine()
    sta VIC_BORDER
    sta VIC_BACKGROUND
    inx
    cpx #BAR_LINES
    bne !line-
    WaitNextLine()
    lda #BLACK
    sta VIC_BORDER
    sta VIC_BACKGROUND
    lda #1
    sta frame.ready                 // tell the main loop a frame is done
    lda #$ff
    sta VIC_IRQ                     // acknowledge the raster interrupt
    jmp KERNAL_IRQ_EXIT

// Rotates the bar colours by one line, so the bars roll.
cycle_colors:
    lda bars
    pha
    ldx #0
!:  lda bars + 1, x
    sta bars, x
    inx
    cpx #BAR_LINES - 1
    bne !-
    pla
    sta bars + BAR_LINES - 1
    rts

// Moves the ball along two sine tables built when assembling.
move_ball:
    ldx ball_pos.step
    lda sine_x, x
    sta VIC_SPR0_X
    lda sine_y, x
    sta VIC_SPR0_Y
    inc ball_pos.step               // 256 steps, then it wraps around
    rts

// RUN/STOP (keyboard row 7, column 7) returns to BASIC.
check_exit:
    lda #%01111111
    sta CIA1_PRA
    lda CIA1_PRB
    and #%10000000
    bne !+
    sei
    lda #0
    sta VIC_IRQ_ENABLE
    sta VIC_SPR_ENABLE
    jmp (RESET_VECTOR)
!:  rts

//------------------------------------------------------------------------------
// Data
//------------------------------------------------------------------------------

frame: {
ready:  .byte 0                     // set by the interrupt once per frame
}

ball_pos: {
step:   .byte 0                     // index into the sine tables
}

// Screen codes for the uppercase character set.
.encoding "screencode_upper"
title:  .text "RASTERKICK  DEMO"
        .byte 0
hint:   .text "RUN/STOP TO EXIT"
        .byte 0

// The copper bars, top to bottom.
bars:
    .byte BLUE, LIGHT_BLUE, CYAN, WHITE, CYAN, LIGHT_BLUE, BLUE, BLACK
    .byte BROWN, ORANGE, LIGHT_RED, YELLOW, WHITE, YELLOW, LIGHT_RED, ORANGE, BROWN, BLACK
    .byte DARK_GREY, GREEN, LIGHT_GREEN, WHITE, LIGHT_GREEN, GREEN, DARK_GREY, BLACK
bars_end:

// Ball path: left-right on a sine, bouncing on |sin|.
sine_x: .fill 256, round(160 + 100 * sin(toRadians(i * 360 / 256)))
sine_y: .fill 256, round(220 - 70 * abs(sin(toRadians(i * 720 / 256))))

// The ball sprite (24 x 21), drawn by Kick Assembler's script language.
.align 64
ball:
.for (var y = 0; y < 21; y++) {
    .for (var col = 0; col < 3; col++) {
        .var bits = 0
        .for (var b = 0; b < 8; b++) {
            .var x = col * 8 + b
            .if (pow(x - 11.5, 2) + pow(y - 10, 2) < 100) {
                .eval bits = bits | (128 >> b)
            }
        }
        .byte bits
    }
}
    .byte 0                         // 64th byte
