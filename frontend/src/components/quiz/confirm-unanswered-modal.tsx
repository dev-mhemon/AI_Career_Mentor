'use client';

import { formatNumber, useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import {
  Modal,
  ModalBody,
  ModalClose,
  ModalDescription,
  ModalFooter,
  ModalHeader,
  ModalTitle,
} from '@/components/ui/modal';

export interface ConfirmUnansweredModalProps {
  open: boolean;
  unansweredCount: number;
  totalCount: number;
  submitting?: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void;
}

/**
 * Confirmation dialog shown when the learner submits a quiz with unanswered questions
 * (`422 UNANSWERED_CONFIRMATION_REQUIRED`, `PRD` §31 / `C05` §14.7 `EP-Q05`).
 */
export function ConfirmUnansweredModal({
  open,
  unansweredCount,
  totalCount,
  submitting = false,
  onClose,
  onConfirmSubmit,
}: ConfirmUnansweredModalProps) {
  const { locale, t } = useI18n();
  const formattedUnanswered = formatNumber(unansweredCount, locale);
  const formattedTotal = formatNumber(totalCount, locale);

  return (
    <Modal
      open={open}
      onClose={onClose}
      disableClose={submitting}
      size="sm"
    >
      <ModalHeader>
        <div className="space-y-1">
          <ModalTitle>{t('quiz.confirmModal.title')}</ModalTitle>
          <ModalDescription>
            {t(
              unansweredCount === 1
                ? 'quiz.confirmModal.descriptionSingular'
                : 'quiz.confirmModal.descriptionPlural',
              { unanswered: formattedUnanswered, total: formattedTotal },
            )}
          </ModalDescription>
        </div>
        <ModalClose />
      </ModalHeader>

      <ModalBody>
        <p className="text-body-sm text-slate-600 dark:text-slate-300">
          {t('quiz.confirmModal.bodyBefore')}
          <span className="font-medium text-slate-900 dark:text-slate-100">
            {t('quiz.confirmModal.iDontKnowQuote')}
          </span>
          {t('quiz.confirmModal.bodyAfter')}
        </p>
      </ModalBody>

      <ModalFooter className="flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          disabled={submitting}
          onClick={onClose}
          className="w-full shrink-0 justify-center whitespace-nowrap border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:w-auto"
        >
          <span>{t('quiz.confirmModal.goBack')}</span>
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={submitting}
          loadingText={t('quiz.confirmModal.submitting')}
          disabled={submitting}
          onClick={onConfirmSubmit}
          className="w-full shrink-0 justify-center whitespace-nowrap sm:w-auto"
        >
          <span>{t('quiz.confirmModal.submitAnyway')}</span>
        </Button>
      </ModalFooter>
    </Modal>
  );
}
