/** The demo page: one of everything, long enough to fill a sheet or two. */
export const welcomeMarkdown = String.raw`# Welcome to notalab.

A quiet place to write science. Type **bold**, *italic*, :u[underlined], ~~struck~~ or ${'`'}inline code${'`'}, and put maths right in a sentence, such as $e^{i\pi}+1=0$. Everything is saved on this device as you type.

## Equations

Press the sigma button, or click any equation to edit it.

$$
\int_{-\infty}^{\infty} e^{-x^{2}}\,dx = \sqrt{\pi}
$$

$$
\nabla \times \mathbf{B} = \mu_0 \mathbf{J} + \mu_0 \varepsilon_0 \frac{\partial \mathbf{E}}{\partial t}
$$

Chemistry works too: $\ce{2H2 + O2 -> 2H2O}$ and $\ce{CO2 + H2O <=> H2CO3}$.

## Tables

Click a cell for row, column and color tools. Drag a column edge to resize it.

:::table{fills="blue,blue,blue;,,;,green,;,,yellow"}
| Quantity | Symbol | Unit |
| - | - | - |
| Force | $F = ma$ | newton (N) |
| Energy | $E = mc^2$ | joule (J) |
| Power | $P = \frac{dW}{dt}$ | watt (W) |
:::

## Code

Pick a language on the block. Enter keeps the indentation; Ctrl+Enter leaves the block.

${'```'}python
import math

def gaussian(x, mean=0.0, sigma=1.0):
    """Normal probability density."""
    z = (x - mean) / sigma
    return math.exp(-0.5 * z * z) / (sigma * math.sqrt(2 * math.pi))

print(f"{gaussian(0):.4f}")  # 0.3989
${'```'}

${'```'}javascript tint=blue
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length
console.log(mean([2, 4, 6])) // 4
${'```'}

## Lists and notes

- [x] Write a first note
- [ ] Add an equation
- [ ] Export it as a PDF

1. Organise documents in folders and subfolders
2. Connect Google Drive to keep a copy online
3. Choose a paper style and page color at the bottom of the editor

> Tip: hover a block to drag, duplicate or delete it.

---

Delete this page whenever you like. A fresh copy is in the account menu under **Open demo page**.
`
