/** Lets node views ask the React shell to open the equation dialog. */
export interface EquationRequest { latex: string; block: boolean; apply: (latex: string) => void }
let handler: (r: EquationRequest) => void = () => {}
export const onEquationRequest = (h: typeof handler) => { handler = h }
export const requestEquation = (r: EquationRequest) => handler(r)
