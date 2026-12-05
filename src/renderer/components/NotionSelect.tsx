import { Children, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, ReactElement, ReactNode, SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

interface Props extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'children'> {
  value: string;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
}

type Option = { value: string; label: string };

function readOptions(children: ReactNode): Option[] {
  return Children.toArray(children).flatMap((child): Option[] => {
    if (!child || typeof child !== 'object' || !('props' in child)) return [];
    const props = (child as ReactElement<{ value?: string; children?: ReactNode }>).props;
    const value = String(props.value ?? props.children ?? '');
    const label = typeof props.children === 'string' ? props.children : value;
    return value ? [{ value, label }] : [];
  });
}

/** Notion-style dropdown shell. A visually hidden native select keeps form
 * semantics and existing automation working; users only see the portaled menu. */
export function NotionSelect({ value, onChange, children, className, style, ...rest }: Props): ReactElement {
  const options = useMemo(() => readOptions(children), [children]);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<CSSProperties>({});
  const selected = options.find((option) => option.value === String(value));

  const place = (): void => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.max(rect.width, 140);
    const estimated = Math.min(options.length * 28 + 10, 320);
    const flip = rect.bottom + estimated > window.innerHeight - 8 && rect.top > estimated + 8;
    setPlacement({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      top: flip ? Math.max(8, rect.top - estimated - 4) : rect.bottom + 4,
      minWidth: width,
      maxHeight: Math.min(320, flip ? rect.top - 12 : window.innerHeight - rect.bottom - 12),
    });
  };

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => menuRef.current?.focus());
    const onPointer = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  const choose = (next: string): void => {
    setOpen(false);
    if (next === String(value)) return;
    onChange({ target: { value: next } } as ChangeEvent<HTMLSelectElement>);
  };

  return (
    <div ref={rootRef} className="notion-select" style={style}>
      <select {...rest} className="notion-select-native" aria-label={rest['aria-label']} value={value}
        onChange={(event) => onChange(event)} tabIndex={-1}>
        {children}
      </select>
      <button ref={triggerRef} type="button" className={`notion-select-trigger ${className ?? ''}`}
        title={rest['aria-label'] ?? selected?.label} aria-haspopup="listbox" aria-expanded={open}
        onClick={() => { place(); setActive(Math.max(0, options.findIndex((item) => item.value === String(value)))); setOpen((current) => !current); }}
        onKeyDown={(event) => { if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') { event.preventDefault(); place(); setOpen(true); } }}>
        <span>{selected?.label ?? value}</span><ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && createPortal(
        <div ref={menuRef} className="notion-select-menu" role="listbox" tabIndex={-1} style={placement}
          aria-label={rest['aria-label']} onKeyDown={(event) => {
            if (event.key === 'Escape') { event.preventDefault(); setOpen(false); triggerRef.current?.focus(); }
            else if (event.key === 'ArrowDown') { event.preventDefault(); setActive((current) => (current + 1) % options.length); }
            else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((current) => (current - 1 + options.length) % options.length); }
            else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); const option = options[active]; if (option) choose(option.value); }
          }}>
          {options.map((option, index) => (
            <button key={option.value} type="button" role="option" aria-selected={option.value === String(value)}
              className={`notion-select-option${index === active ? ' is-active' : ''}`}
              onMouseEnter={() => setActive(index)} onClick={() => choose(option.value)}>
              <span>{option.label}</span>{option.value === String(value) && <Check size={13} aria-hidden="true" />}
            </button>
          ))}
        </div>, document.body,
      )}
    </div>
  );
}
