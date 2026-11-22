// src/hooks/useConfirm.js
import { useState, useCallback } from 'react';

/**
 * Custom hook to trigger professional confirmation dialogs imperatively with async/await.
 *
 * Example usage:
 * const { confirm, dialogProps } = useConfirm();
 *
 * const handleDelete = async () => {
 *   const ok = await confirm({
 *     title: 'Archive Product',
 *     message: 'This will archive the product and its variants. Continue?',
 *     confirmLabel: 'Archive',
 *     variant: 'destructive',
 *   });
 *   if (ok) {
 *     // perform archive
 *   }
 * };
 *
 * return (
 *   <>
 *     <MyScreen ... />
 *     <ConfirmDialog {...dialogProps} />
 *   </>
 * );
 */
export function useConfirm() {
  const [dialogState, setDialogState] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    cancelLabel: 'Cancel',
    variant: 'primary',
    icon: null,
    resolve: null,
  });

  const confirm = useCallback(
    ({
      title = 'Confirm Action',
      message = 'Are you sure you want to proceed?',
      confirmLabel = 'Confirm',
      cancelLabel = 'Cancel',
      variant = 'primary',
      icon = null,
    } = {}) => {
      return new Promise((resolve) => {
        setDialogState({
          isOpen: true,
          title,
          message,
          confirmLabel,
          cancelLabel,
          variant,
          icon,
          resolve,
        });
      });
    },
    []
  );

  const handleConfirm = useCallback(() => {
    if (dialogState.resolve) {
      dialogState.resolve(true);
    }
    setDialogState((prev) => ({ ...prev, isOpen: false, resolve: null }));
  }, [dialogState]);

  const handleCancel = useCallback(() => {
    if (dialogState.resolve) {
      dialogState.resolve(false);
    }
    setDialogState((prev) => ({ ...prev, isOpen: false, resolve: null }));
  }, [dialogState]);

  return {
    confirm,
    dialogProps: {
      visible: dialogState.isOpen,
      title: dialogState.title,
      message: dialogState.message,
      confirmLabel: dialogState.confirmLabel,
      cancelLabel: dialogState.cancelLabel,
      variant: dialogState.variant,
      icon: dialogState.icon,
      onConfirm: handleConfirm,
      onCancel: handleCancel,
    },
  };
}

export default useConfirm;
