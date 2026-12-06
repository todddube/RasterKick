// Fixture for the VICE debugger tests: a loop that calls a nested subroutine.
BasicUpstart2(start)
start:
    sei
    ldx #0
loop:
    jsr outer
    inx
    jmp loop
outer:
    lda #1
    jsr inner
    sta $0400
    rts
inner:
    clc
    adc #2
    rts
