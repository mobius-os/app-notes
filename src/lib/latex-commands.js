// Suggestions for `\command` inside a formula. `insert` marks where the caret
// goes with `|`; every further empty `{}` is a stop the Tab key walks to.
// `show` is what the menu draws when the command alone would be meaningless.

const plain = (names) => names.trim().split(/\s+/).map((name) => ({ name, insert: `\\${name} |`, show: `\\${name}` }))

const TEMPLATES = [
  ['frac', '\\frac{|}{}', '\\frac{a}{b}'],
  ['sqrt', '\\sqrt{|}', '\\sqrt{x}'],
  ['sum', '\\sum_{|}^{}', '\\sum_{i}^{n}'],
  ['int', '\\int_{|}^{}', '\\int_{a}^{b}'],
  ['lim', '\\lim_{|}', '\\lim_{x \\to 0}'],
  ['prod', '\\prod_{|}^{}', '\\prod_{i}^{n}'],
  ['text', '\\text{|}', '\\text{text}'],
  ['mathbb', '\\mathbb{|}', '\\mathbb{R}'],
  ['mathbf', '\\mathbf{|}', '\\mathbf{v}'],
  ['mathcal', '\\mathcal{|}', '\\mathcal{L}'],
  ['mathrm', '\\mathrm{|}', '\\mathrm{d}'],
  ['operatorname', '\\operatorname{|}', '\\operatorname{f}'],
  ['binom', '\\binom{|}{}', '\\binom{n}{k}'],
  ['hat', '\\hat{|}', '\\hat{x}'],
  ['bar', '\\bar{|}', '\\bar{x}'],
  ['vec', '\\vec{|}', '\\vec{x}'],
  ['dot', '\\dot{|}', '\\dot{x}'],
  ['tilde', '\\tilde{|}', '\\tilde{x}'],
  ['overline', '\\overline{|}', '\\overline{AB}'],
  ['underbrace', '\\underbrace{|}_{}', '\\underbrace{x}_{n}'],
  ['boxed', '\\boxed{|}', '\\boxed{x}'],
  ['left', '\\left( | \\right)', '\\left( x \\right)'],
  ['matrix', '\\begin{bmatrix} | & \\\\ & \\end{bmatrix}', '\\begin{bmatrix} a & b \\\\ c & d \\end{bmatrix}'],
  ['cases', '\\begin{cases} | & \\\\ & \\end{cases}', '\\begin{cases} a \\\\ b \\end{cases}'],
  ['aligned', '\\begin{aligned} | &= \\\\ &= \\end{aligned}', '\\begin{aligned} a &= b \\\\ &= c \\end{aligned}'],
].map(([name, insert, show]) => ({ name, insert, show }))

export const LATEX_COMMANDS = [
  ...TEMPLATES.filter((c) => c.name !== 'aligned'),
  ...plain(`alpha beta gamma delta epsilon varepsilon zeta eta theta iota kappa lambda mu nu xi pi rho
    sigma tau phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega
    infty partial nabla cdot times div pm mp leq geq neq approx equiv sim propto ll gg
    to rightarrow leftarrow Rightarrow Leftarrow Leftrightarrow mapsto implies iff
    in notin subset subseteq supset cup cap emptyset setminus forall exists neg land lor
    sin cos tan log ln exp min max arg det dim ker
    ldots cdots vdots ddots quad oplus otimes circ star dagger perp parallel angle
    hbar ell Re Im langle rangle lceil rceil lfloor rfloor`),
  // Last, so `\\al` offers alpha first.
  ...TEMPLATES.filter((c) => c.name === 'aligned'),
]

// Best matches for what was typed after the backslash: names that start with it,
// in list order (templates first), exact case before loose case.
export function matchCommands(typed, limit = 8) {
  const loose = typed.toLowerCase()
  const starts = LATEX_COMMANDS.filter((c) => c.name.toLowerCase().startsWith(loose))
  const rank = (c) => (c.name === typed ? 0 : c.name.startsWith(typed) ? 1 : 2)
  return starts.map((c, i) => [rank(c), i, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map((x) => x[2])
}
