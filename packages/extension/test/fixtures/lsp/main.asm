#import "util.asm"
BasicUpstart2(start)
.const BORDER = $d020
start:
    jsr clear
    lda #0
    sta BORDER
loop:
    jmp loop
