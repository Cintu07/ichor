export const SAMPLES = [
['start here.md', `# start here

this is a sample. open any of the three on the shelf, then throw your own files at it.

ichor turns every format into the same clean page. a book, a pdf, a pasted article and a readme all get the same type, the same width and the same controls.

## getting things in

- **open a file** with the button, or drop one anywhere on the window.
- **paste a page.** on any website select all, copy, then paste here. menus and ads get stripped.
- **paste raw text or markdown.** it opens the moment it lands.

## moving around

| key | what it does |
|---|---|
| j, k or space | scroll |
| t | contents |
| / | search |
| + and - | text size |
| p | next paper |
| esc | back to the shelf |

## the shelf

covers fill up as you read. a full cover means a finished book, and ichor reopens each one at the line you left.

> everything stays in this browser. nothing is uploaded, and there is no account.

## why it feels instant

only the screen you can see is laid out. the rest waits until you scroll near it, so a note and a 5 mb book open at about the same speed.

\`\`\`js
show(first_screen)     // only what you can see
idle(fill_the_rest)    // then catch up
\`\`\`

open **aa** to change the paper, the face and the spacing. the time the last open took is written at the bottom of that panel.
`],
['dot.asm', `; float dot(const float *a, const float *b, size_t n)
; sysv abi: rdi = a, rsi = b, rdx = n (a multiple of 32), result in xmm0
; sample file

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
`],
['planets.csv', `planet,diameter km,day hours,year days,kind
mercury,4879,4222.6,88.0,rock
venus,12104,2802.0,224.7,rock
earth,12756,24.0,365.2,rock
mars,6792,24.7,687.0,rock
jupiter,142984,9.9,4331,gas giant
saturn,120536,10.7,10747,gas giant
uranus,51118,17.2,30589,ice giant
neptune,49528,16.1,59800,ice giant
`]];
