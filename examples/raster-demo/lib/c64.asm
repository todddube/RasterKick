#importonce
//==============================================================================
// c64.asm: the C64 addresses the demos use.
// Hover any name (or any $d0xx number) in VS Code to see what the register does.
//==============================================================================

.label CPU_PORT        = $01      // memory configuration
.label IRQ_VECTOR      = $0314    // KERNAL's IRQ vector (2 bytes)
.label SCREEN          = $0400    // default screen (40 x 25 characters)
.label SPRITE_PTRS     = $07f8    // sprite pointers of the default screen
.label COLOR_RAM       = $d800    // one colour per character cell

.label VIC_SPR0_X      = $d000
.label VIC_SPR0_Y      = $d001
.label VIC_CTRL1       = $d011    // bit 7 = raster line bit 8
.label VIC_RASTER      = $d012
.label VIC_SPR_ENABLE  = $d015
.label VIC_IRQ         = $d019    // write 1s to acknowledge
.label VIC_IRQ_ENABLE  = $d01a
.label VIC_BORDER      = $d020
.label VIC_BACKGROUND  = $d021
.label VIC_SPR0_COLOR  = $d027

.label CIA1_PRA        = $dc00    // keyboard column select
.label CIA1_PRB        = $dc01    // keyboard row read
.label CIA1_ICR        = $dc0d
.label CIA2_ICR        = $dd0d

.label KERNAL_IRQ_EXIT = $ea81    // pulls Y, X, A and returns from the interrupt
.label RESET_VECTOR    = $fffc
