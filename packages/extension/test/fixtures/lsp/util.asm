#importonce
// Clears the screen.
clear:
    lda #$20
    ldx #0
!:  sta $0400,x
    inx
    bne !-
    rts
