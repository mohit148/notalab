import { useEffect, useRef, useState } from 'react'
import katex from '../editor/katex'
import { MathfieldElement } from 'mathlive'
import type { EquationRequest } from '../editor/bridge'
import { Modal } from '../ui/Modal'

MathfieldElement.fontsDirectory = null // fonts are bundled through mathlive/fonts.css
MathfieldElement.soundsDirectory = null

type Template = [string, string]
const greek: Template[] = 'alpha α,beta β,gamma γ,delta δ,epsilon ε,theta θ,lambda λ,mu μ,nu ν,pi π,rho ρ,sigma σ,tau τ,phi φ,psi ψ,omega ω,Gamma Γ,Delta Δ,Theta Θ,Lambda Λ,Sigma Σ,Phi Φ,Psi Ψ,Omega Ω'
  .split(',').map((p) => { const [name, sign] = p.split(' '); return [sign, `\\${name}`] })
const groups: Record<string, Template[]> = {
  Math: [
    ['a/b', '\\frac{#@}{#?}'], ['√', '\\sqrt{#@}'], ['ⁿ√', '\\sqrt[#?]{#@}'], ['xⁿ', '#@^{#?}'], ['xₙ', '#@_{#?}'],
    ['∫', '\\int_{#?}^{#?} #? \\, dx'], ['∑', '\\sum_{#?}^{#?} #?'], ['∏', '\\prod_{#?}^{#?} #?'],
    ['lim', '\\lim_{#? \\to #?} #?'], ['[ ]', '\\begin{bmatrix} #? & #? \\\\ #? & #? \\end{bmatrix}'],
    ['( )', '\\begin{pmatrix} #? & #? \\\\ #? & #? \\end{pmatrix}'],
    ['aligned', '\\begin{aligned} #? &= #? \\\\ #? &= #? \\end{aligned}'], ['cases', '\\begin{cases} #? & #? \\\\ #? & #? \\end{cases}'],
    ['±', '\\pm'], ['×', '\\times'], ['·', '\\cdot'], ['≤', '\\le'], ['≥', '\\ge'], ['≠', '\\ne'], ['≈', '\\approx'],
    ['→', '\\to'], ['∞', '\\infty'], ['∈', '\\in'],
  ],
  Greek: greek,
  Physics: [
    ['vector', '\\vec{#@}'], ['unit vector', '\\hat{#@}'], ['ẋ', '\\dot{#@}'], ['ẍ', '\\ddot{#@}'],
    ['d/dt', '\\frac{d #?}{dt}'], ['∂/∂t', '\\frac{\\partial #?}{\\partial t}'], ['∇·', '\\nabla \\cdot #?'], ['∇×', '\\nabla \\times #?'],
    ['∇²', '\\nabla^2 #?'], ['∮', '\\oint #? \\cdot d\\vec{l}'], ['ℏ', '\\hbar'], ['|ψ⟩', '\\left| #? \\right\\rangle'],
    ['⟨ψ|', '\\left\\langle #? \\right|'], ['⟨a|b⟩', '\\langle #? \\mid #? \\rangle'], ['ε₀', '\\varepsilon_0'], ['μ₀', '\\mu_0'],
    ['×10ⁿ', '\\times 10^{#?}'], ['unit', '\\,\\mathrm{#?}'], ['°', '^{\\circ}'], ['Å', '\\text{Å}'], ['∝', '\\propto'],
    ['≪', '\\ll'], ['≫', '\\gg'], ['F = ma', '\\vec{F} = m\\vec{a}'], ['E = mc²', 'E = mc^{2}'],
  ],
  // mhchem is typed as plain text, so these go into the source box instead of the visual field
  Chemistry: [
    ['H₂O', '\\ce{H2O}'], ['SO₄²⁻', '\\ce{SO4^2-}'], ['A → B', '\\ce{A -> B}'], ['A ⇌ B', '\\ce{A <=> B}'],
    ['heat', '\\ce{A ->[\\Delta] B}'], ['catalyst', '\\ce{A ->[catalyst] B}'], ['reaction', '\\ce{2H2 + O2 -> 2H2O}'],
    ['isotope', '\\ce{^{14}_{6}C}'], ['state', '\\ce{NaCl(aq)}'], ['precipitate ↓', '\\ce{AgCl v}'], ['gas ↑', '\\ce{H2 ^}'],
    ['bonds', '\\ce{CH2=CH2}'], ['hydrate', '\\ce{CuSO4*5H2O}'], ['e⁻', '\\ce{e-}'], ['mol/L', '\\pu{1.5 mol//L}'], ['ΔH', '\\Delta H^{\\circ}'],
  ],
}

export function EquationDialog({ request, onClose }: { request: EquationRequest; onClose: () => void }) {
  const [latex, setLatex] = useState(request.latex)
  const [group, setGroup] = useState(() => (/\\(ce|pu)\b/.test(request.latex) ? 'Chemistry' : 'Math'))
  const source = useRef<HTMLTextAreaElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const field = useRef<MathfieldElement | null>(null)

  useEffect(() => {
    const mf = new MathfieldElement()
    mf.value = request.latex
    // only user input changes the LaTeX, so opening an equation never rewrites it
    mf.addEventListener('input', () => setLatex(mf.value))
    host.current!.append(mf)
    field.current = mf
    setTimeout(() => mf.focus(), 0)
    return () => {
      window.mathVirtualKeyboard?.hide()
      mf.remove()
    }
  }, [request])

  let error = ''
  let preview = ''
  try {
    preview = katex.renderToString(latex, { displayMode: request.block, throwOnError: true, trust: false })
  } catch (e) {
    error = (e as Error).message.replace('KaTeX parse error: ', '')
  }
  const typed = (value: string) => { setLatex(value); field.current!.setValue(value, { silenceNotifications: true }) }
  const insert = (tex: string) => {
    if (group === 'Chemistry') {
      const box = source.current!
      typed(box.value.slice(0, box.selectionStart) + tex + box.value.slice(box.selectionEnd))
      requestAnimationFrame(() => { box.focus(); box.selectionStart = box.selectionEnd = box.value.indexOf(tex) + tex.length - 1 })
    } else {
      field.current!.insert(tex, { focus: true, selectionMode: 'placeholder' })
      setLatex(field.current!.value)
    }
  }
  const save = () => { if (latex.trim()) request.apply(latex.trim()) }

  return (
    <Modal title={request.block ? 'Block equation' : 'Inline equation'} onClose={onClose} wide>
      {(close) => (
        <div onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { save(); close() } }}>
          <div className="tabs" role="tablist">
            {Object.keys(groups).map((g) => <button key={g} role="tab" aria-selected={g === group} className={g === group ? 'active' : ''} onClick={() => setGroup(g)}>{g}</button>)}
          </div>
          <div className="templates">
            {groups[group].map(([label, tex]) => (
              <button key={label} title={tex.replace(/#[@?]/g, '□')} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(tex)}>{label}</button>
            ))}
          </div>
          {group === 'Chemistry' && <p className="muted hint">Type formulas inside \ce{'{…}'} in the LaTeX box, for example \ce{'{Fe^3+ + 3OH- -> Fe(OH)3}'}.</p>}
          <div ref={host} className="mathfield" />
          <label>LaTeX source
            <textarea ref={source} value={latex} rows={3} spellCheck={false} onChange={(e) => typed(e.target.value)} />
          </label>
          {error ? <p className="error">{error}</p> : <div className="eq-preview" dangerouslySetInnerHTML={{ __html: preview }} />}
          <menu>
            <button onClick={() => close()}>Cancel</button>
            <button className="primary" onClick={() => { save(); close() }} disabled={!latex.trim()}>Save (Ctrl+Enter)</button>
          </menu>
        </div>
      )}
    </Modal>
  )
}
