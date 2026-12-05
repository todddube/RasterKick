BasicUpstart2(start)
.const BORDER = $d020
start:
    lda #0
    sta BORDER
    jsr sub
loop: inc BORDER
    .break
    jmp loop
sub: {
  ldx #1
  .watch $d021
  rts
}
.segment Drive [start=$0500, dest="DISKDRIVE"]
drv: nop
