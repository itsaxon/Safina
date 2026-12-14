import logoLight from '../assets/logo.png';
import logoDark from '../assets/logo-dark.png';
import appIcon from '../../../build/icon.png';

type SafineLogoProps = {
  className?: string;
  alt?: string;
  decorative?: boolean;
  /** Use the packaged app icon at small sizes so the portrait isn't cropped. */
  mark?: boolean;
};

/**
 * Theme-adaptive Safine logo:
 * - Light mode: black-ink portrait on the light logo backdrop
 * - Dark mode: white-ink portrait on the dark logo backdrop
 */
export default function SafineLogo({ className = '', alt = '', decorative = false, mark = false }: SafineLogoProps) {
  if (mark) {
    return <img src={appIcon} alt={decorative ? '' : alt} className={className}
      aria-hidden={decorative || undefined} draggable={false} />;
  }
  return (
    <span
      className={`safine-logo-wrap${className ? ` ${className}` : ''}`}
      aria-hidden={decorative || undefined}
    >
      <img
        src={logoLight}
        alt={decorative ? '' : alt}
        className="safine-logo-img is-light"
        draggable={false}
      />
      <img
        src={logoDark}
        alt={decorative ? '' : alt}
        className="safine-logo-img is-dark"
        draggable={false}
      />
    </span>
  );
}
