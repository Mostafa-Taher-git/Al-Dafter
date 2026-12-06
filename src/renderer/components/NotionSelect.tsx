import { Children, Fragment, useMemo } from 'react';
import type { ChangeEvent, ReactElement, ReactNode, SelectHTMLAttributes } from 'react';
import * as Select from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';

interface Props extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'children'> {
  value: string;
  onChange: (event: ChangeEvent<HTMLSelectElement>) => void;
  children: ReactNode;
}

type Option = { value: string; label: string; disabled: boolean };

/** Radix Select cannot use an empty string as an item value, so map it to a sentinel. */
const EMPTY_VALUE = '__al_dafter_empty_option__';

function readOptions(children: ReactNode): Option[] {
  return Children.toArray(children).flatMap((child): Option[] => {
    if (!child || typeof child !== 'object' || !('props' in child)) return [];
    const element = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    // Flatten fragments so grouped <option> lists are not silently dropped.
    if (element.type === Fragment) return readOptions(element.props.children);
    const props = element.props;
    if (props.value === undefined && typeof props.children !== 'string') return [];
    const value = String(props.value ?? props.children ?? '');
    const label = typeof props.children === 'string' ? props.children : value;
    return [{ value, label, disabled: props.disabled === true }];
  });
}

/** Notion-style dropdown built on Radix Select: portaled, collision-aware, fully keyboard accessible. */
export function NotionSelect({ value, onChange, children, className, style, id, disabled, title, ...rest }: Props): ReactElement {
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
        className={`notion-select-trigger ${className ?? ''}`}
        style={style}
        aria-label={ariaLabel}
        title={title ?? ariaLabel ?? selected?.label}
        aria-describedby={rest['aria-describedby']}
      >
        <Select.Value placeholder={selected?.label ?? current}>{selected?.label}</Select.Value>
        <Select.Icon className="notion-select-chevron" aria-hidden="true"><ChevronDown size={13} /></Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="notion-select-menu"
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          aria-label={ariaLabel}
        >
          <Select.Viewport className="notion-select-viewport">
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value === '' ? EMPTY_VALUE : option.value}
                disabled={option.disabled}
                className="notion-select-option"
                data-value={option.value}
              >
                <Select.ItemText>{option.label}</Select.ItemText>
                <Select.ItemIndicator className="notion-select-check" aria-hidden="true"><Check size={13} /></Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
