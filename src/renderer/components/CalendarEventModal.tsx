import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlarmClock, ArrowLeft, ArrowRight, Bell, BellOff, CalendarDays, Check, ChevronRight, Clock,
  ExternalLink, FileText, Globe2, MapPin, Minus, Paperclip, Play, Plus, Repeat, Search,
  Settings, Smile, Square, Trash2, Users, Video, Volume2, X,
} from 'lucide-react';
import {
  ALERT_PRESETS, ALERT_STYLE_OPTIONS, BUILTIN_RINGTONES, CALENDAR_COLORS,
  SILENT_RINGTONE_ID, calendarColorHex, createDefaultCalendarDraft, formatAlertLabel,
  formatAlertStyleLabel, formatDateChip, formatFileSizeShort, formatRepeatLabel,
  formatTimeDisplay, formatTimezoneSummary, getTimezoneOptions, localTimeZone,
  resolveRingtoneName,
} from '../../shared/calendar.js';
import type {
  CalendarAlertStyle, CalendarAttachment, CalendarEntryKind, CalendarEventEntry,
  CalendarRepeatUnit,
} from '../../shared/types.js';
import { api } from '../api';
import { uploadAsset } from '../assets';
import { useRingtones } from '../ringtone-context';
import { shouldAutoFocusInput } from '../viewport';
import { IconPicker } from './IconPicker';
import { WorkspaceSelect } from './WorkspaceSelect';
import { PageIcon } from './PageIcon';
import { WorkspaceDialog, WorkspacePopover } from './RadixUI';

type SubView = 'main' | 'alert' | 'repeat' | 'sound' | 'timezone';

interface Props {
  open: boolean;
  initialEvent: CalendarEventEntry | null;
  initialKind: CalendarEntryKind;
  selectedDate: Date;
  onClose: () => void;
  onSave: (entry: CalendarEventEntry) => Promise<void> | void;
  onDelete?: (id: string) => Promise<void> | void;
  onOpenLinkedPage?: (entry: CalendarEventEntry) => Promise<void> | void;
  onOpenRingtoneSettings?: () => void;
  onError: (message: string) => void;
}

export function CalendarEventModal({
  open, initialEvent, initialKind, selectedDate, onClose, onSave, onDelete,
  onOpenLinkedPage, onOpenRingtoneSettings, onError,
}: Props): React.ReactElement | null {
  const { customRingtones, defaultRingtoneId, playingId, togglePreview, stopPreview } = useRingtones();
  const isEditing = Boolean(initialEvent);

  const [draft, setDraft] = useState<CalendarEventEntry>(() =>
    initialEvent ? { ...initialEvent } : createDefaultCalendarDraft(initialKind, selectedDate, defaultRingtoneId),
  );
  const [subView, setSubView] = useState<SubView>('main');
  const [saving, setSaving] = useState(false);
  const [uploadingAtt, setUploadingAtt] = useState(false);
  const [participantInput, setParticipantInput] = useState('');
  const [tzSearch, setTzSearch] = useState('');
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [colorPickerOpen, setColorPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Custom early-alert controls inside the Alert sub-view.
  const [customAlertNum, setCustomAlertNum] = useState(30);
  const [customAlertUnit, setCustomAlertUnit] = useState<'minutes' | 'hours' | 'days'>('minutes');

  const titleRef = useRef<HTMLInputElement>(null);
  const iconBtnRef = useRef<HTMLButtonElement>(null);
  const attFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const base = initialEvent
      ? { ...initialEvent, participants: [...(initialEvent.participants ?? [])], attachments: [...(initialEvent.attachments ?? [])] }
      : createDefaultCalendarDraft(initialKind, selectedDate, defaultRingtoneId);
    setDraft(base);
    setSubView('main');
    setConfirmDelete(false);
    setParticipantInput('');
    setTzSearch('');
    setIconPickerOpen(false);
    setColorPickerOpen(false);
    if (base.alertMinutes !== null && !ALERT_PRESETS.some((p) => p.minutes === base.alertMinutes)) {
      if (base.alertMinutes % 1440 === 0) {
        setCustomAlertUnit('days');
        setCustomAlertNum(base.alertMinutes / 1440);
      } else if (base.alertMinutes % 60 === 0) {
        setCustomAlertUnit('hours');
        setCustomAlertNum(base.alertMinutes / 60);
      } else {
        setCustomAlertUnit('minutes');
        setCustomAlertNum(Math.max(1, base.alertMinutes));
      }
    }
  }, [defaultRingtoneId, initialEvent, initialKind, open, selectedDate]);

  useEffect(() => {
    if (!open) stopPreview();
    return () => stopPreview();
  }, [open, stopPreview]);

  const timezones = useMemo(() => (subView === 'timezone' ? getTimezoneOptions() : []), [subView]);
  const filteredTimezones = useMemo(() => {
    const q = tzSearch.trim().toLowerCase();
    if (!q) return timezones;
    return timezones.filter((tz) =>
      tz.label.toLowerCase().includes(q)
      || tz.id.toLowerCase().includes(q)
      || tz.offsetLabel.toLowerCase().includes(q),
    );
  }, [timezones, tzSearch]);

  if (!open) return null;

  const isReminder = draft.kind === 'reminder';
  const accentHex = calendarColorHex(draft.color);
  const presetMatched = ALERT_PRESETS.some((p) => p.minutes === draft.alertMinutes);

  const patch = (next: Partial<CalendarEventEntry>): void => {
    setDraft((current) => ({ ...current, ...next, updatedAt: Date.now() }));
  };

  const switchKind = (nextKind: CalendarEntryKind): void => {
    if (draft.kind === nextKind) return;
    setDraft((current) => ({
      ...current,
      kind: nextKind,
      icon: !current.icon || current.icon === '📅' || current.icon === '🔔'
        ? (nextKind === 'event' ? '📅' : '🔔')
        : current.icon,
      allDay: nextKind === 'reminder' ? false : current.allDay,
      endDate: nextKind === 'reminder' ? current.startDate : (current.endDate < current.startDate ? current.startDate : current.endDate),
      endTime: nextKind === 'reminder' ? undefined : (current.endTime || '09:00'),
      alertStyle: nextKind === 'reminder' && current.alertStyle === 'notification' ? 'fullscreen_short' : current.alertStyle,
      updatedAt: Date.now(),
    }));
  };

  const handleStartDateChange = (value: string): void => {
    if (!value) return;
    patch({
      startDate: value,
      endDate: draft.kind === 'reminder' || draft.endDate < value ? value : draft.endDate,
    });
  };

  const handleEndDateChange = (value: string): void => {
    if (!value) return;
    patch({ endDate: value < draft.startDate ? draft.startDate : value });
  };

  const addParticipant = (): void => {
    const name = participantInput.trim();
    if (!name) return;
    const existing = draft.participants ?? [];
    if (!existing.some((item) => item.toLowerCase() === name.toLowerCase())) {
      patch({ participants: [...existing, name.slice(0, 80)] });
    }
    setParticipantInput('');
  };

  const removeParticipant = (name: string): void => {
    patch({ participants: (draft.participants ?? []).filter((item) => item !== name) });
  };

  const handleUploadAttachment = async (file: File): Promise<void> => {
    setUploadingAtt(true);
    try {
      const asset = await uploadAsset(file);
      const entry: CalendarAttachment = {
        id: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        asset,
        mime: file.type || 'application/octet-stream',
        size: file.size,
      };
      patch({ attachments: [...(draft.attachments ?? []), entry] });
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploadingAtt(false);
    }
  };

  const applyCustomAlert = (num: number, unit: 'minutes' | 'hours' | 'days'): void => {
    const clamped = Math.max(1, Math.min(999, Math.floor(num || 1)));
    setCustomAlertNum(clamped);
    setCustomAlertUnit(unit);
    const mult = unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1;
    patch({ alertMinutes: clamped * mult });
  };

  const handleSubmit = async (): Promise<void> => {
    const cleanTitle = draft.title.trim();
    if (!cleanTitle) {
      titleRef.current?.focus();
      onError(`Enter a title for this ${isReminder ? 'reminder' : 'event'}.`);
      return;
    }
    const cleanVideo = draft.videoUrl?.trim() ?? '';
    if (cleanVideo && !/^https?:\/\/\S+$/i.test(cleanVideo)) {
      onError('Meeting link must start with http:// or https://.');
      return;
    }
    setSaving(true);
    try {
      stopPreview();
      const now = Date.now();
      await onSave({
        ...draft,
        title: cleanTitle,
        location: draft.location?.trim() || undefined,
        videoUrl: cleanVideo || undefined,
        notes: draft.notes?.trim() || undefined,
        endDate: isReminder ? draft.startDate : (draft.endDate < draft.startDate ? draft.startDate : draft.endDate),
        endTime: isReminder || draft.allDay ? undefined : draft.endTime,
        startTime: draft.allDay ? undefined : draft.startTime,
        updatedAt: now,
        createdAt: draft.createdAt || now,
      });
      onClose();
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (): Promise<void> => {
    if (!initialEvent || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    stopPreview();
    await onDelete(initialEvent.id);
    onClose();
  };

  const ringtoneLabel = resolveRingtoneName(draft.ringtoneId, customRingtones);
  const soundSummary = draft.ringtoneId === SILENT_RINGTONE_ID
    ? `${formatAlertStyleLabel(draft.alertStyle)} · Silent`
    : `${formatAlertStyleLabel(draft.alertStyle)} · ${ringtoneLabel}`;

  return (
    <WorkspaceDialog
      open={open}
      onOpenChange={(next) => { if (!next) { stopPreview(); onClose(); } }}
      className="calendar-composer-dialog"
      overlayClassName="modal-backdrop calendar-composer-backdrop"
      ariaLabel={isEditing ? `Edit ${isReminder ? 'reminder' : 'event'}` : `New ${isReminder ? 'reminder' : 'event'}`}
      title={isEditing ? `Edit ${isReminder ? 'reminder' : 'event'}` : `New ${isReminder ? 'reminder' : 'event'}`}
      initialFocusRef={shouldAutoFocusInput() ? titleRef : undefined}
      onEscapeKeyDown={(event) => {
        if (iconPickerOpen || colorPickerOpen) return;
        if (subView !== 'main') {
          event.preventDefault();
          stopPreview();
          setSubView('main');
          return;
        }
        if (confirmDelete) {
          event.preventDefault();
          setConfirmDelete(false);
        }
      }}
    >
      {/* Top bar: either Event|Reminder segmented pill (main) or Back header (sub-view) */}
      {subView === 'main' ? (
        <header className="cal-composer-head">
          <div className="cal-kind-switch" role="tablist" aria-label="Entry type">
            <button
              type="button"
              role="tab"
              aria-selected={!isReminder}
              className={`cal-kind-tab${!isReminder ? ' is-active' : ''}`}
              onClick={() => switchKind('event')}
            >
              Event
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isReminder}
              className={`cal-kind-tab${isReminder ? ' is-active' : ''}`}
              onClick={() => switchKind('reminder')}
            >
              Reminder
            </button>
          </div>
          <button type="button" className="icon-button small cal-composer-close" aria-label="Close calendar composer" onClick={() => { stopPreview(); onClose(); }}>
            <X size={16} />
          </button>
        </header>
      ) : (
        <header className="cal-subview-head">
          <button type="button" className="cal-subview-back" onClick={() => { stopPreview(); setSubView('main'); }}>
            <ArrowLeft size={16} />
            <strong>
              {subView === 'alert' ? 'Early alert'
                : subView === 'repeat' ? 'Repeat'
                  : subView === 'sound' ? 'Alert & ringtone'
                    : 'Timezone'}
            </strong>
          </button>
        </header>
      )}

      {/* Scrollable body */}
      <div className="cal-composer-body">
        {subView === 'main' && (
          <div className="cal-composer-card">
            {/* Title + Icon + Color Dot */}
            <div className="cal-title-row">
              <input
                ref={titleRef}
                className="cal-title-input"
                dir="auto"
                value={draft.title}
                onChange={(event) => patch({ title: event.target.value })}
                placeholder={isReminder ? 'Reminder title' : 'Event title'}
                aria-label={isReminder ? 'Reminder title' : 'Event title'}
                maxLength={240}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    void handleSubmit();
                  }
                }}
              />
              {!isReminder && (
                <button
                  ref={iconBtnRef}
                  type="button"
                  className="cal-icon-btn"
                  aria-label="Choose event icon"
                  title="Choose icon"
                  onClick={() => setIconPickerOpen((curr) => !curr)}
                >
                  {draft.icon ? <PageIcon name={draft.icon} size={18} /> : <Smile size={18} />}
                </button>
              )}
              <WorkspacePopover
                open={colorPickerOpen}
                onOpenChange={setColorPickerOpen}
                className="cal-color-popover"
                role="dialog"
                ariaLabel="Choose color"
                align="end"
                trigger={
                  <button
                    type="button"
                    className="cal-color-btn"
                    aria-label="Choose event color"
                    title="Choose color"
                    aria-expanded={colorPickerOpen}
                  >
                    <span className="cal-color-dot" style={{ backgroundColor: accentHex }} />
                  </button>
                }
              >
                <div className="cal-color-grid">
                  {CALENDAR_COLORS.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      className={`cal-color-swatch${draft.color === swatch.id ? ' is-selected' : ''}`}
                      aria-label={swatch.label}
                      aria-pressed={draft.color === swatch.id}
                      onClick={() => { patch({ color: swatch.id }); setColorPickerOpen(false); }}
                    >
                      <span style={{ backgroundColor: swatch.hex }} />
                    </button>
                  ))}
                </div>
              </WorkspacePopover>
            </div>

            {iconPickerOpen && (
              <IconPicker
                ariaLabel="Choose event icon"
                value={draft.icon || ''}
                anchor={iconBtnRef.current ?? undefined}
                onSelect={(icon) => { patch({ icon }); setIconPickerOpen(false); }}
                onRemove={() => { patch({ icon: '' }); setIconPickerOpen(false); }}
                onClose={() => setIconPickerOpen(false)}
                onError={onError}
              />
            )}

            {/* Schedule Section */}
            {!isReminder ? (
              <div className="cal-schedule-section">
                <div className="cal-field-row cal-allday-row">
                  <span className="cal-field-icon" aria-hidden="true"><Clock size={17} /></span>
                  <span className="cal-field-label">All day</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.allDay}
                    aria-label="All day"
                    className={`toggle-switch ${draft.allDay ? 'is-on' : ''}`}
                    onClick={() => patch({
                      allDay: !draft.allDay,
                      startTime: draft.allDay ? (draft.startTime || '08:00') : undefined,
                      endTime: draft.allDay ? (draft.endTime || '09:00') : undefined,
                    })}
                  >
                    <span />
                  </button>
                </div>

                <div className="cal-date-range">
                  <div className="cal-date-col">
                    <span className="cal-date-caption">{formatDateChip(draft.startDate)}</span>
                    <input
                      type="date"
                      className="cal-native-picker"
                      aria-label="Start date"
                      value={draft.startDate}
                      onChange={(event) => handleStartDateChange(event.target.value)}
                    />
                    {!draft.allDay && (
                      <input
                        type="time"
                        className="cal-native-picker cal-time-picker"
                        aria-label="Start time"
                        value={draft.startTime || '08:00'}
                        onChange={(event) => patch({ startTime: event.target.value || '08:00' })}
                      />
                    )}
                  </div>
                  <span className="cal-range-arrow" aria-hidden="true"><ArrowRight size={16} /></span>
                  <div className="cal-date-col">
                    <span className="cal-date-caption">{formatDateChip(draft.endDate)}</span>
                    <input
                      type="date"
                      className="cal-native-picker"
                      aria-label="End date"
                      min={draft.startDate}
                      value={draft.endDate}
                      onChange={(event) => handleEndDateChange(event.target.value)}
                    />
                    {!draft.allDay && (
                      <input
                        type="time"
                        className="cal-native-picker cal-time-picker"
                        aria-label="End time"
                        value={draft.endTime || '09:00'}
                        onChange={(event) => patch({ endTime: event.target.value || '09:00' })}
                      />
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="cal-reminder-schedule">
                <div className="cal-field-row">
                  <span className="cal-field-icon" aria-hidden="true"><CalendarDays size={17} /></span>
                  <div className="cal-inline-picker-group">
                    <span className="cal-date-caption">{formatDateChip(draft.startDate)}</span>
                    <input
                      type="date"
                      className="cal-native-picker"
                      aria-label="Reminder date"
                      value={draft.startDate}
                      onChange={(event) => handleStartDateChange(event.target.value)}
                    />
                  </div>
                </div>
                <div className="cal-field-row">
                  <span className="cal-field-icon" aria-hidden="true"><Clock size={17} /></span>
                  {draft.startTime ? (
                    <div className="cal-inline-picker-group">
                      <input
                        type="time"
                        className="cal-native-picker cal-time-picker"
                        aria-label="Reminder time"
                        value={draft.startTime}
                        onChange={(event) => patch({ startTime: event.target.value || undefined })}
                      />
                      <span className="cal-time-hint">{formatTimeDisplay(draft.startTime)}</span>
                      <button
                        type="button"
                        className="cal-clear-time-btn"
                        aria-label="Remove reminder time"
                        title="Remove time"
                        onClick={() => patch({ startTime: undefined })}
                      >
                        <Minus size={14} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="cal-add-time-btn"
                      onClick={() => patch({ startTime: '08:00' })}
                    >
                      <Plus size={14} />Add time
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Location (Event only) */}
            {!isReminder && (
              <div className="cal-field-row">
                <span className="cal-field-icon" aria-hidden="true"><MapPin size={17} /></span>
                <input
                  className="cal-row-input"
                  dir="auto"
                  value={draft.location ?? ''}
                  onChange={(event) => patch({ location: event.target.value })}
                  placeholder="Location"
                  aria-label="Location"
                  maxLength={240}
                />
              </div>
            )}

            {/* Early alert */}
            <button type="button" className="cal-field-row cal-nav-row" onClick={() => setSubView('alert')}>
              <span className="cal-field-icon" aria-hidden="true"><Bell size={17} /></span>
              <span className="cal-field-value" dir="auto">{formatAlertLabel(draft.alertMinutes, draft.kind)}</span>
              <ChevronRight size={15} className="cal-row-chevron" aria-hidden="true" />
            </button>

            {/* Repeat */}
            <button type="button" className="cal-field-row cal-nav-row" onClick={() => setSubView('repeat')}>
              <span className="cal-field-icon" aria-hidden="true"><Repeat size={17} /></span>
              <span className="cal-field-value" dir="auto">{formatRepeatLabel(draft.repeatUnit, draft.repeatInterval)}</span>
              <ChevronRight size={15} className="cal-row-chevron" aria-hidden="true" />
            </button>

            {/* Alert style & Ringtone */}
            <button type="button" className="cal-field-row cal-nav-row" onClick={() => setSubView('sound')}>
              <span className="cal-field-icon" aria-hidden="true"><AlarmClock size={17} /></span>
              <span className="cal-field-value" dir="auto">{soundSummary}</span>
              <ChevronRight size={15} className="cal-row-chevron" aria-hidden="true" />
            </button>

            {/* Notes */}
            <div className="cal-field-row cal-notes-row">
              <span className="cal-field-icon" aria-hidden="true"><FileText size={17} /></span>
              <div className="cal-notes-col">
                <textarea
                  className="cal-notes-input"
                  dir="auto"
                  rows={2}
                  value={draft.notes ?? ''}
                  onChange={(event) => patch({ notes: event.target.value })}
                  placeholder="Notes"
                  aria-label="Notes"
                />
                {onOpenLinkedPage && (
                  <button
                    type="button"
                    className="cal-linked-page-btn"
                    onClick={() => void onOpenLinkedPage(draft)}
                  >
                    <FileText size={13} />
                    {draft.linkedPageId ? 'Open linked notes page' : 'Create & open full notes page'}
                  </button>
                )}
              </div>
            </div>

            {/* Event-only rich fields: Video link, Attachments, People, Timezone */}
            {!isReminder && (
              <>
                <div className="cal-field-row">
                  <span className="cal-field-icon" aria-hidden="true"><Video size={17} /></span>
                  <input
                    className="cal-row-input"
                    type="url"
                    dir="ltr"
                    value={draft.videoUrl ?? ''}
                    onChange={(event) => patch({ videoUrl: event.target.value })}
                    placeholder="Video conference link (https://…)"
                    aria-label="Video conference link"
                  />
                  {draft.videoUrl && /^https?:\/\/\S+$/i.test(draft.videoUrl.trim()) && (
                    <button
                      type="button"
                      className="icon-button small"
                      aria-label="Open video link"
                      title="Open link"
                      onClick={() => void api.openExternal(draft.videoUrl!.trim())}
                    >
                      <ExternalLink size={14} />
                    </button>
                  )}
                </div>

                <div className="cal-field-row cal-attachments-row">
                  <span className="cal-field-icon" aria-hidden="true"><Paperclip size={17} /></span>
                  <div className="cal-attachments-col">
                    <div className="cal-attachments-head">
                      <button
                        type="button"
                        className="cal-inline-action"
                        disabled={uploadingAtt}
                        onClick={() => attFileRef.current?.click()}
                      >
                        {uploadingAtt ? 'Attaching…' : 'Add attachment'}
                      </button>
                      <input
                        ref={attFileRef}
                        type="file"
                        className="visually-hidden"
                        tabIndex={-1}
                        aria-label="Upload event attachment"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.target.value = '';
                          if (file) void handleUploadAttachment(file);
                        }}
                      />
                    </div>
                    {(draft.attachments?.length ?? 0) > 0 && (
                      <div className="cal-chip-list">
                        {draft.attachments!.map((att) => (
                          <span className="cal-chip" key={att.id}>
                            <span dir="auto">{att.name}</span>
                            <small>{formatFileSizeShort(att.size)}</small>
                            <button
                              type="button"
                              aria-label={`Remove ${att.name}`}
                              onClick={() => patch({ attachments: (draft.attachments ?? []).filter((item) => item.id !== att.id) })}
                            >
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="cal-field-row cal-participants-row">
                  <span className="cal-field-icon" aria-hidden="true"><Users size={17} /></span>
                  <div className="cal-participants-col">
                    <div className="cal-participant-input-wrap">
                      <input
                        className="cal-row-input"
                        dir="auto"
                        value={participantInput}
                        onChange={(event) => setParticipantInput(event.target.value)}
                        placeholder="Add participant name"
                        aria-label="Add participant"
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault();
                            addParticipant();
                          }
                        }}
                      />
                      {participantInput.trim() && (
                        <button type="button" className="cal-inline-action" onClick={addParticipant}>Add</button>
                      )}
                    </div>
                    {(draft.participants?.length ?? 0) > 0 && (
                      <div className="cal-chip-list">
                        {draft.participants!.map((person) => (
                          <span className="cal-chip" key={person}>
                            <span dir="auto">{person}</span>
                            <button type="button" aria-label={`Remove ${person}`} onClick={() => removeParticipant(person)}>
                              <X size={12} />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <button type="button" className="cal-field-row cal-nav-row" onClick={() => setSubView('timezone')}>
                  <span className="cal-field-icon" aria-hidden="true"><Globe2 size={17} /></span>
                  <span className="cal-field-value" dir="auto">{formatTimezoneSummary(draft.timezone)}</span>
                  <ChevronRight size={15} className="cal-row-chevron" aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        )}

        {/* Sub-view: Early alert */}
        {subView === 'alert' && (
          <div className="cal-subview-card" role="radiogroup" aria-label="Early alert options">
            {ALERT_PRESETS.map((preset) => {
              const selected = draft.alertMinutes === preset.minutes;
              const label = preset.minutes === null && isReminder ? 'No early alert' : preset.label;
              return (
                <button
                  key={String(preset.minutes)}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`cal-radio-row${selected ? ' is-selected' : ''}`}
                  onClick={() => patch({ alertMinutes: preset.minutes })}
                >
                  <span className="cal-radio-dot" aria-hidden="true" />
                  <span>{label}</span>
                </button>
              );
            })}
            <div className={`cal-radio-row cal-custom-alert-row${!presetMatched && draft.alertMinutes !== null ? ' is-selected' : ''}`}>
              <button
                type="button"
                role="radio"
                aria-checked={!presetMatched && draft.alertMinutes !== null}
                className="cal-custom-alert-trigger"
                onClick={() => applyCustomAlert(customAlertNum, customAlertUnit)}
              >
                <span className="cal-radio-dot" aria-hidden="true" />
                <span>
                  <strong dir="auto">Custom</strong>
                  <small dir="auto">{formatAlertLabel(customAlertNum * (customAlertUnit === 'days' ? 1440 : customAlertUnit === 'hours' ? 60 : 1), draft.kind)}</small>
                </span>
              </button>
              <div className="cal-custom-alert-controls">
                <input
                  type="number"
                  min={1}
                  max={999}
                  aria-label="Custom alert amount"
                  value={customAlertNum}
                  onChange={(event) => applyCustomAlert(Number(event.target.value), customAlertUnit)}
                />
                <WorkspaceSelect
                  aria-label="Custom alert unit"
                  value={customAlertUnit}
                  onChange={(event) => applyCustomAlert(customAlertNum, event.target.value as 'minutes' | 'hours' | 'days')}
                >
                  <option value="minutes">minutes before</option>
                  <option value="hours">hours before</option>
                  <option value="days">days before</option>
                </WorkspaceSelect>
              </div>
            </div>
          </div>
        )}

        {/* Sub-view: Repeat */}
        {subView === 'repeat' && (
          <div className="cal-subview-wrap">
            <p className="cal-subview-summary" dir="auto">
              {draft.repeatUnit === 'none'
                ? `This ${isReminder ? 'reminder' : 'event'} doesn't repeat.`
                : `Repeats ${formatRepeatLabel(draft.repeatUnit, draft.repeatInterval).toLowerCase()}.`}
            </p>
            <div className="cal-subview-card" role="radiogroup" aria-label="Repeat options">
              {(['none', 'day', 'week', 'month', 'year'] as CalendarRepeatUnit[]).map((unit) => {
                const selected = draft.repeatUnit === unit;
                const unitLabel = unit === 'day' ? 'day(s)' : unit === 'week' ? 'week(s)' : unit === 'month' ? 'month(s)' : 'year(s)';
                return (
                  <div
                    key={unit}
                    className={`cal-radio-row${selected ? ' is-selected' : ''}`}
                    onClick={() => patch({ repeatUnit: unit, repeatInterval: unit === 'none' ? 1 : Math.max(1, draft.repeatInterval) })}
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="cal-radio-btn"
                      onClick={(event) => {
                        event.stopPropagation();
                        patch({ repeatUnit: unit, repeatInterval: unit === 'none' ? 1 : Math.max(1, draft.repeatInterval) });
                      }}
                    >
                      <span className="cal-radio-dot" aria-hidden="true" />
                      {unit === 'none' ? <span>Don&apos;t repeat</span> : <span>Every</span>}
                    </button>
                    {unit !== 'none' && (
                      <div className="cal-repeat-inline" onClick={(event) => event.stopPropagation()}>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          aria-label={`Repeat every N ${unitLabel}`}
                          value={selected ? draft.repeatInterval : 1}
                          onFocus={() => { if (!selected) patch({ repeatUnit: unit, repeatInterval: 1 }); }}
                          onChange={(event) => patch({ repeatUnit: unit, repeatInterval: Math.max(1, Math.min(365, Math.floor(Number(event.target.value) || 1))) })}
                        />
                        <span>{unitLabel}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Sub-view: Sound & Alert Style */}
        {subView === 'sound' && (
          <div className="cal-subview-wrap">
            <h4 className="cal-subview-heading">Alert style</h4>
            <div className="cal-subview-card" role="radiogroup" aria-label="Alert style">
              {ALERT_STYLE_OPTIONS.map((option) => {
                const selected = draft.alertStyle === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`cal-radio-row cal-style-row${selected ? ' is-selected' : ''}`}
                    onClick={() => patch({ alertStyle: option.id as CalendarAlertStyle })}
                  >
                    <span className="cal-radio-dot" aria-hidden="true" />
                    <span className="cal-style-copy">
                      <strong>{option.title}</strong>
                      <small>{option.subtitle}</small>
                    </span>
                    {selected && <Check size={15} className="cal-check-mark" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>

            <div className="cal-subview-heading-row">
              <h4 className="cal-subview-heading">Ringtone</h4>
              {onOpenRingtoneSettings && (
                <button
                  type="button"
                  className="cal-manage-rings-btn"
                  onClick={() => { stopPreview(); onClose(); onOpenRingtoneSettings(); }}
                >
                  <Settings size={13} />Manage ringtones
                </button>
              )}
            </div>

            <div className="cal-subview-card" role="radiogroup" aria-label="Ringtone">
              <div className={`cal-radio-row cal-ring-pick-row${draft.ringtoneId === SILENT_RINGTONE_ID ? ' is-selected' : ''}`}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={draft.ringtoneId === SILENT_RINGTONE_ID}
                  className="cal-radio-btn"
                  onClick={() => { stopPreview(); patch({ ringtoneId: SILENT_RINGTONE_ID }); }}
                >
                  <span className="cal-radio-dot" aria-hidden="true" />
                  <BellOff size={14} aria-hidden="true" />
                  <span>Silent (no sound)</span>
                </button>
              </div>

              {BUILTIN_RINGTONES.map((ring) => {
                const selected = draft.ringtoneId === ring.id;
                const isPlaying = playingId === ring.id;
                return (
                  <div className={`cal-radio-row cal-ring-pick-row${selected ? ' is-selected' : ''}`} key={ring.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="cal-radio-btn"
                      onClick={() => patch({ ringtoneId: ring.id })}
                    >
                      <span className="cal-radio-dot" aria-hidden="true" />
                      <span className="cal-ring-label">
                        <strong>{ring.name}</strong>
                        <small>{ring.description}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`ringtone-play-btn small${isPlaying ? ' is-playing' : ''}`}
                      aria-label={isPlaying ? `Stop ${ring.name}` : `Play ${ring.name}`}
                      onClick={() => togglePreview(ring.id)}
                    >
                      {isPlaying ? <Square size={12} /> : <Play size={12} />}
                    </button>
                  </div>
                );
              })}

              {customRingtones.map((ring) => {
                const selected = draft.ringtoneId === ring.id;
                const isPlaying = playingId === ring.id;
                return (
                  <div className={`cal-radio-row cal-ring-pick-row${selected ? ' is-selected' : ''}`} key={ring.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className="cal-radio-btn"
                      onClick={() => patch({ ringtoneId: ring.id })}
                    >
                      <span className="cal-radio-dot" aria-hidden="true" />
                      <Volume2 size={14} aria-hidden="true" />
                      <span className="cal-ring-label">
                        <strong dir="auto">{ring.name}</strong>
                        <small>Custom · {formatFileSizeShort(ring.size)}</small>
                      </span>
                    </button>
                    <button
                      type="button"
                      className={`ringtone-play-btn small${isPlaying ? ' is-playing' : ''}`}
                      aria-label={isPlaying ? `Stop ${ring.name}` : `Play ${ring.name}`}
                      onClick={() => togglePreview(ring.id)}
                    >
                      {isPlaying ? <Square size={12} /> : <Play size={12} />}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Sub-view: Timezone */}
        {subView === 'timezone' && (
          <div className="cal-subview-wrap">
            <div className="cal-tz-search-bar">
              <Search size={15} aria-hidden="true" />
              <input
                value={tzSearch}
                onChange={(event) => setTzSearch(event.target.value)}
                placeholder="City / country / region"
                aria-label="Search timezone"
                autoFocus={shouldAutoFocusInput()}
              />
              <button
                type="button"
                className="secondary-button small"
                onClick={() => { patch({ timezone: localTimeZone() }); setSubView('main'); }}
              >
                Local
              </button>
            </div>
            <div className="cal-subview-card cal-tz-list">
              {filteredTimezones.slice(0, 120).map((tz) => {
                const selected = (draft.timezone || localTimeZone()) === tz.id;
                return (
                  <button
                    key={tz.id}
                    type="button"
                    className={`cal-tz-item${selected ? ' is-selected' : ''}`}
                    onClick={() => { patch({ timezone: tz.id }); setSubView('main'); }}
                  >
                    <strong>{tz.label}</strong>
                    <small>{tz.offsetLabel}</small>
                  </button>
                );
              })}
              {filteredTimezones.length === 0 && (
                <div className="cal-tz-empty">No timezones match &ldquo;{tzSearch}&rdquo;.</div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Pinned bottom pill footer */}
      {subView === 'main' ? (
        <footer className="cal-composer-footer">
          {isEditing && onDelete && (
            <button
              type="button"
              className={`cal-delete-btn${confirmDelete ? ' is-confirming' : ''}`}
              onClick={() => void handleDelete()}
            >
              <Trash2 size={14} />
              {confirmDelete ? 'Confirm delete' : 'Delete'}
            </button>
          )}
          <div className="cal-footer-pill">
            <button type="button" className="cal-pill-cancel" onClick={() => { stopPreview(); onClose(); }}>
              Cancel
            </button>
            <span className="cal-pill-sep" aria-hidden="true" />
            <button
              type="button"
              className="cal-pill-save"
              disabled={saving || !draft.title.trim()}
              onClick={() => void handleSubmit()}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </footer>
      ) : (
        <footer className="cal-composer-footer">
          <button type="button" className="primary-button cal-subview-done" onClick={() => { stopPreview(); setSubView('main'); }}>
            <Check size={15} />Done
          </button>
        </footer>
      )}
    </WorkspaceDialog>
  );
}
