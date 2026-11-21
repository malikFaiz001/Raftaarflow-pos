// src/components/ConfirmationModal.jsx
import React from 'react';
import ConfirmDialog from './ConfirmDialog';

/**
 * Backwards-compatible ConfirmationModal wrapper that renders the enhanced ConfirmDialog.
 */
export default function ConfirmationModal(props) {
  return <ConfirmDialog {...props} />;
}
