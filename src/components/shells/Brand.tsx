import { cn } from '@/lib/cn';

export interface BrandProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const sizeClass = { sm: 'text-xl', md: 'text-2xl', lg: 'text-display-sm', xl: 'text-display-lg' } as const;

/** Serif wordmark. Inherits text colour, so it works on white and on ink. */
export function Brand({ size = 'md', className }: BrandProps) {
  return (
    <span className={cn('inline-flex items-baseline gap-1.5 font-display font-medium leading-none tracking-tight', sizeClass[size], className)}>
      <span className="italic">The</span>{' '}
      <span>Bridal Vault</span>
    </span>
  );
}
