#importonce
//==============================================================================
// macros.asm: small helpers. Type a macro name and "(" to see its parameters.
//==============================================================================

// Sets the border and the background colour.
.macro SetColors(border, background) {
    lda #border
    sta VIC_BORDER
    lda #background
    sta VIC_BACKGROUND
}

// Waits until the raster beam is on a new line (any line).
.macro WaitNextLine() {
    ldy VIC_RASTER
!:  cpy VIC_RASTER
    beq !-
}
