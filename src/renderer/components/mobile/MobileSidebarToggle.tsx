import logo from '../../assets/al-dafter-logo.png';

/**
 * The single mobile sidebar trigger: the AL-Dafter logo only, matching the
 * desktop collapsed-sidebar affordance. Shared by the hub pill bar and the
 * 48px page header so they can never drift.
 */
export function MobileSidebarToggle({ onToggle, className = '' }: { onToggle: () => void; className?: string }): React.ReactElement {
  return (
    <button
      type="button"
      className={`mobile-sidebar-logo ${className}`.trim()}
      aria-label="Open sidebar"
      title="Open sidebar"
      onClick={onToggle}
    >
      <img src={logo} alt="" />
    </button>
  );
}
