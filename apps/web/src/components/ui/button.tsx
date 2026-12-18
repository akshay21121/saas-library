import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.985]',
  {
    variants: {
      variant: {
        default:
          'bg-[#123B60] text-white shadow-sm hover:bg-[#0E2F4E] hover:shadow',
        orange:
          'bg-gradient-to-r from-[#F28C28] to-[#EA7814] text-white shadow-sm hover:brightness-105 hover:shadow',
        royal:
          'bg-blue-600 text-white shadow-sm hover:bg-blue-700 hover:shadow',
        secondary:
          'bg-slate-100 text-slate-800 border border-slate-200/70 hover:bg-slate-200/80',
        soft:
          'bg-blue-50/90 text-[#123B60] border border-blue-200/80 hover:bg-blue-100/80',
        outline:
          'border border-slate-200/90 bg-white text-slate-700 shadow-2xs hover:bg-slate-50 hover:border-slate-300 hover:text-slate-900',
        destructive:
          'bg-rose-600 text-white shadow-sm hover:bg-rose-700',
        ghost:
          'text-slate-600 hover:bg-slate-100/90 hover:text-slate-900',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-lg px-3 text-xs',
        lg: 'h-10 rounded-xl px-6',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size, className }))} {...props} />
  ),
);
Button.displayName = 'Button';
