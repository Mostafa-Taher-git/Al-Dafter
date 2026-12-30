import { Children, Fragment, useMemo } from 'react';
import type { ChangeEvent, ReactElement, ReactNode, SelectHTMLAttributes } from 'react';
import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { useModalLayer } from './RadixUI';

interface Props extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'children'> {
  value: string;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
}

type Option = { value: string; label: string; disabled: boolean };

/** Radix Select cannot use an empty string as an item value, so map it to a sentinel. */
const EMPTY_VALUE = '__al_dafter_empty_option__';

/** Plain text of a React children tree (strings, numbers and arrays thereof). */
function textOf(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map(textOf).join('');
  return '';
}

export function readOptions(children: ReactNode): Option[] {
  return Children.toArray(children).flatMap((child): Option[] => {
    if (!child || typeof child !== 'object' || !('props' in child)) return [];
    const element = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    // Flatten fragments so grouped <option> lists are not silently dropped.
    if (element.type === Fragment) return readOptions(element.props.children);
    const props = element.props;
    if (props.value === undefined && textOf(props.children) === '') return [];
    const value = String(props.value ?? textOf(props.children));
    // JSX like {title} (row) yields an array of strings; join it instead of showing the raw value.
    const label = textOf(props.children) || value;
    return [{ value, label, disabled: props.disabled === true }];
  });
}

/** Notion-style dropdown built on Radix Select: portaled, collision-aware, fully keyboard accessible. */
export function WorkspaceSelect({ value, onChange, children, className, style, id, disabled, title, ...rest }: Props): ReactElement {
  const modalHost = useModalLayer();
  const options = useMemo(() => readOptions(children), [children]);
  const current = String(value ?? '');
  const selected = options.find((option) => option.value === current);
  const ariaLabel = rest['aria-label'];

  const emit = (next: string): void => {
    onChange({ target: { value: next } } as ChangeEvent<HTMLSelectElement>);
  };

  return (
    <Select.Root
      value={current === '' ? EMPTY_VALUE : current}
      disabled={disabled}
      onValueChange={(next) => emit(next === EMPTY_VALUE ? '' : next)}
    >
      <Select.Trigger
        id={id}
        className={`ws-select-trigger ${className ?? ''}`}
        style={style}
        aria-label={ariaLabel}
        title={title ?? ariaLabel ?? selected?.label}
        aria-describedby={rest['aria-describedby']}
      >
        <Select.Value placeholder={selected?.label ?? current}>{selected?.label}</Select.Value>
        <Select.Icon className="ws-select-chevron" aria-hidden="true"><ChevronDown size={13} /></Select.Icon>
      </Select.Trigger>
      <Select.Portal container={modalHost ?? undefined}>
        <Select.Content
          className="ws-select-menu"
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          aria-label={ariaLabel}
          onPointerDown={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
          onEscapeKeyDown={(event) => {
            // Escape belongs to the dropdown only; never let it reach parent dialog/page handlers.
            event.stopPropagation();
          }}
        >
          <Select.Viewport className="ws-select-viewport">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value === '' ? EMPTY_VALUE : option.value}
                disabled={option.disabled}
                className="ws-select-option"
                data-value={option.value}
              >
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator className="ws-select-check" aria-hidden="true"><Check size={13} /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
