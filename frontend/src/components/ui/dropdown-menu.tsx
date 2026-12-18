import * as DM from '@radix-ui/react-dropdown-menu';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '@/lib/utils';

export const DropdownMenu = DM.Root;
export const DropdownMenuTrigger = DM.Trigger;
export const DropdownMenuGroup = DM.Group;
export const DropdownMenuRadioGroup = DM.RadioGroup;

export const DropdownMenuContent = forwardRef<ElementRef<typeof DM.Content>, ComponentPropsWithoutRef<typeof DM.Content>>(
  function DropdownMenuContent({ className, sideOffset = 6, ...props }, ref) {
    return (
      <DM.Portal>
        <DM.Content
          ref={ref}
          sideOffset={sideOffset}
          className={cn(
            'z-50 min-w-48 overflow-hidden rounded-card border bg-popover p-1.5 text-popover-foreground shadow-lifted',
            'data-[state=open]:animate-[menu-in_150ms_ease-out]',
            className,
          )}
          {...props}
        />
      </DM.Portal>
    );
  },
);

const item = 'relative flex cursor-default select-none items-center gap-2 rounded-[8px] px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground';

export const DropdownMenuItem = forwardRef<ElementRef<typeof DM.Item>, ComponentPropsWithoutRef<typeof DM.Item>>(
  function DropdownMenuItem({ className, ...props }, ref) {
    return <DM.Item ref={ref} className={cn(item, className)} {...props} />;
  },
);

export const DropdownMenuRadioItem = forwardRef<ElementRef<typeof DM.RadioItem>, ComponentPropsWithoutRef<typeof DM.RadioItem>>(
  function DropdownMenuRadioItem({ className, children, ...props }, ref) {
    return (
      <DM.RadioItem ref={ref} className={cn(item, 'ps-8', className)} {...props}>
        <span className="absolute start-2.5 flex size-4 items-center justify-center">
          <DM.ItemIndicator>
            <span className="block size-2 rounded-full bg-primary" />
          </DM.ItemIndicator>
        </span>
        {children}
      </DM.RadioItem>
    );
  },
);

export function DropdownMenuLabel({ className, ...props }: ComponentPropsWithoutRef<typeof DM.Label>) {
  return <DM.Label className={cn('px-2.5 py-1.5 text-xs font-medium text-muted-foreground', className)} {...props} />;
}
export function DropdownMenuSeparator({ className, ...props }: ComponentPropsWithoutRef<typeof DM.Separator>) {
  return <DM.Separator className={cn('-mx-1.5 my-1.5 h-px bg-border', className)} {...props} />;
}
