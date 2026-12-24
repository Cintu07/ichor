export const SAMPLES = [
['start here.md', `# start here

hello. this is a sample, so scroll it, poke it, then take it off the shelf.

ichor turns whatever you give it into the same quiet page. a novel, a pdf from college, an article full of ads, a readme. same letters, same width, nothing else on the screen.

## putting things in

press the round button. open a file, paste what you copied, or give it a link. on a computer you can also drop a file anywhere.

## watch the corner

every document gets a drawing. it starts as a faint sketch, and the pen goes over it as you read. when the drawing is done, so are you.

## things worth knowing

- **listen** reads aloud from where you are. it skips citations, page numbers and the list of references. press *voice* to pick another one.
- **select any line** and press *keep this line*. kept lines wait under contents.
- **find** searches the whole thing, not just this screen.
- close it whenever you like. it opens again at the same spot. peeking at an endnote does not lose your place.
- something came out wrong? open **look** and press *this looks broken*.
- it works with no internet once you have opened it one time.

## keeping it safe

press *keep safe* on the shelf. you can save one zip with everything in it, or sync your devices with 8 drawings. no email, no password.

> nothing you open here is uploaded, unless you turn on sync. then it is locked on your device first, and the server cannot read it.

## if you have a keyboard

| key | what it does |
|---|---|
| j, k, space | move |
| t | contents |
| / | find |
| l | listen |
| + and - | text size |
| p | change the paper |
| esc | back to the shelf |
`, 'cat'],
['dot.asm', `; float dot(const float *a, const float *b, size_t n)
; sysv abi: rdi = a, rsi = b, rdx = n (a multiple of 32), result in xmm0
; a sample

global dot
section .text

dot:
    vxorps  ymm0, ymm0, ymm0        ; four accumulators, because fma has
    vxorps  ymm1, ymm1, ymm1        ; about 4 cycles of latency and one
    vxorps  ymm2, ymm2, ymm2        ; accumulator would make every fma
    vxorps  ymm3, ymm3, ymm3        ; wait for the one before it
    test    rdx, rdx
    jz      .sum

.loop:
    vmovups ymm4, [rdi]
    vmovups ymm5, [rdi + 32]
    vmovups ymm6, [rdi + 64]
    vmovups ymm7, [rdi + 96]
    vfmadd231ps ymm0, ymm4, [rsi]
    vfmadd231ps ymm1, ymm5, [rsi + 32]
    vfmadd231ps ymm2, ymm6, [rsi + 64]
    vfmadd231ps ymm3, ymm7, [rsi + 96]
    add     rdi, 128
    add     rsi, 128
    sub     rdx, 32
    jnz     .loop

.sum:
    vaddps  ymm0, ymm0, ymm1
    vaddps  ymm2, ymm2, ymm3
    vaddps  ymm0, ymm0, ymm2
    vextractf128 xmm1, ymm0, 1      ; fold 8 lanes to 4
    vaddps  xmm0, xmm0, xmm1
    vhaddps xmm0, xmm0, xmm0        ; 4 to 2
    vhaddps xmm0, xmm0, xmm0        ; 2 to 1
    vzeroupper
    ret
`, 'beetle'],
['planets.csv', `planet,diameter km,day hours,year days,kind
mercury,4879,4222.6,88.0,rock
venus,12104,2802.0,224.7,rock
earth,12756,24.0,365.2,rock
mars,6792,24.7,687.0,rock
jupiter,142984,9.9,4331,gas giant
saturn,120536,10.7,10747,gas giant
uranus,51118,17.2,30589,ice giant
neptune,49528,16.1,59800,ice giant
`, 'planet']];
