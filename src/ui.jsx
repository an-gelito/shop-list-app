import { useEffect, useId, useRef } from 'react'

const PATHS = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  list: 'M9 6h12M9 12h12M9 18h12M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2',
  scan: 'M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M8 8v8M12 8v8M16 8v8',
  stores: 'M4 10v10h16V10M3 10l2-6h14l2 6zM10 20v-6h4v6',
  spending: 'M5 20v-7M12 20V4M19 20v-10',
}

export const Icon = ({ name }) => (
  <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={PATHS[name]} /></svg>
)

export function Dialog({ title, onClose, children }) {
  const ref = useRef(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="between">
        <h2 id={id}>{title}</h2>
        <button type="button" className="text" onClick={onClose}>Close</button>
      </div>
      {children}
    </dialog>
  )
}

export function Confirm({ title, text, yes, onYes, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <button type="button" className="main" onClick={() => { onYes(); onClose() }}>{yes}</button>
    </Dialog>
  )
}

/** A button that opens the phone's own camera, or its photos. */
export function PhotoButton({ camera, className, disabled, onPhoto, children }) {
  const input = useRef(null)
  return (
    <>
      <button type="button" className={className} disabled={disabled} onClick={() => input.current.click()}>{children}</button>
      <input ref={input} type="file" accept="image/*" capture={camera ? 'environment' : undefined} hidden
        onChange={(e) => {
          const file = e.target.files[0]
          e.target.value = ''
          if (file) onPhoto(file)
        }} />
    </>
  )
}
