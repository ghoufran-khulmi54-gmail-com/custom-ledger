import { forwardRef, type ButtonHTMLAttributes, type AnchorHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "accent" | "destructive";
export type ButtonSize = "default" | "sm" | "icon";
type Appearance = { variant?: ButtonVariant; size?: ButtonSize; className?: string };
function classes({variant = "primary", size = "default", className = ""}: Appearance) {
  return `ga-button btn btn-${variant} btn-${size} ${className}`;
}

/** Native button from the desk's .btn family; events, refs and form attributes pass through. */
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & Appearance>(
  function Button({variant, size, className, type = "button", ...props}, ref) {
    return <button ref={ref} type={type} className={classes({variant,size,className})} {...props}/>;
  }
);

/** Source navigation links keep actual hrefs and normal browser link behavior. */
export const ButtonLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement> & Appearance>(
  function ButtonLink({variant = "secondary", size, className, ...props}, ref) {
    return <a ref={ref} className={classes({variant,size,className})} {...props}/>;
  }
);
