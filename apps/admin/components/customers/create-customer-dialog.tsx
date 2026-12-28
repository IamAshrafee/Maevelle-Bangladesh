'use client';

import * as React from 'react';
import { UserPlus } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { CreateCustomerForm } from './create-customer-form';

export interface CreateCustomerDialogProps {
  readonly onCustomerCreated?: (customer: { id: string; displayName: string }) => void;
  readonly open?: boolean;
  readonly onOpenChange?: (open: boolean) => void;
  readonly trigger?: React.ReactNode;
}

export function CreateCustomerDialog({
  onCustomerCreated,
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  trigger,
}: CreateCustomerDialogProps) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const title = React.useRef<HTMLHeadingElement>(null);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? setControlledOpen! : setInternalOpen;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? (
        <DialogTrigger render={trigger as React.ReactElement} />
      ) : (
        <DialogTrigger
          render={
            <Button size="default">
              <UserPlus className="size-3.5 mr-1.5" aria-hidden="true" />
              Add Customer
            </Button>
          }
        />
      )}
      <DialogContent
        className="sm:max-w-xl max-h-[90vh] overflow-y-auto p-5 sm:p-6"
        initialFocus={title}
      >
        <DialogHeader className="border-b pb-3 mb-2">
          <DialogTitle
            ref={title}
            tabIndex={-1}
            className="flex items-center gap-2 text-base font-semibold"
          >
            <span className="flex size-7 items-center justify-center rounded-md bg-primary/10 text-primary">
              <UserPlus className="size-4" />
            </span>
            Add New Customer
          </DialogTitle>
          <DialogDescription className="text-xs text-muted-foreground">
            Register a verified customer profile with contact information and optional delivery
            address.
          </DialogDescription>
        </DialogHeader>

        <CreateCustomerForm
          isDialog
          onCancel={() => setOpen(false)}
          onSuccess={(newCustomer) => {
            setOpen(false);
            onCustomerCreated?.(newCustomer);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
