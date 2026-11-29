/** The non-preview states of IMPORT-PREVIEW: checking, error, restoring and failed (DS-04 sections 11.3, 11.4, 11.6). */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  findNodeHandle,
  ScrollView,
  View,
} from 'react-native';
import { t, tp, type MessageKey } from '../../../lib/i18n';
import { Button, ContentColumn, Icon, Text } from '../../../ui/components';
import { useAnnounce } from '../../../ui/hooks/useAnnounce';
import { useDelayedFlag } from '../../../ui/hooks/useDelayedFlag';
import { useLocale } from '../../../ui/hooks/useLocale';
import { useTheme } from '../../../ui/theme';
import { formatBytes } from '../format';
import type { CheckStage } from '../import';
import type { RestoreFailure, RestoreStage } from '../restore';
import type { FlowError } from '../useImportFlow';

const CHECK_STAGE: Record<CheckStage, MessageKey> = {
  size: 'imp.stage.size',
  read: 'imp.stage.read',
  check: 'imp.stage.check',
  links: 'imp.stage.links',
};

const RESTORE_STAGE: Record<RestoreStage, MessageKey> = {
  safety: 'imp.stage.safety',
  replace: 'imp.stage.replace',
  reminders: 'imp.stage.reminders',
};

/** Indeterminate indicator plus a title and a line of stage text. Not a live region: it would chatter. */
function Progress({
  title,
  stage,
  note,
  testID,
}: {
  title: string;
  stage: string;
  note?: string;
  testID: string;
}) {
  const { space, color } = useTheme();
  return (
    <ContentColumn>
      <View
        testID={testID}
        accessible
        accessibilityLabel={`${title}. ${stage}`}
        accessibilityState={{ busy: true }}
        style={{ alignItems: 'center', paddingTop: space.xxxl, gap: space.md }}
      >
        <ActivityIndicator size="large" color={color.accent} accessibilityLabel={title} />
        <Text variant="title2" heading style={{ textAlign: 'center' }}>
          {title}
        </Text>
        <Text color="textSecondary" style={{ textAlign: 'center' }}>
          {stage}
        </Text>
        {note ? (
          <Text variant="footnote" color="textSecondary" style={{ textAlign: 'center' }}>
            {note}
          </Text>
        ) : null}
      </View>
    </ContentColumn>
  );
}

export function CheckingView({ stage, onCancel }: { stage: CheckStage; onCancel: () => void }) {
  const slow = useDelayedFlag(true, 3000);
  const { space } = useTheme();
  // The slow note is said once; the stage text is not a live region (it would chatter).
  useAnnounce(slow ? t('imp.checking.slow') : null, 0);
  return (
    <View>
      <Progress
        testID="import-checking"
        title={t('imp.checking')}
        stage={t(CHECK_STAGE[stage])}
        note={slow ? t('imp.checking.slow') : undefined}
      />
      <View style={{ alignItems: 'center', paddingTop: space.xl }}>
        <Button
          variant="text"
          label={t('common.cancel')}
          onPress={onCancel}
          testID="import-cancel"
        />
      </View>
    </View>
  );
}

export function RestoringView({ stage }: { stage: RestoreStage }) {
  return (
    <Progress
      testID="import-restoring"
      title={t('imp.restoring')}
      stage={t(RESTORE_STAGE[stage])}
      note={t('imp.restoring.keepOpen')}
    />
  );
}

interface ErrorCopy {
  title: string;
  message: string;
}

function copyFor(error: FlowError, undoMode: boolean, size: string): ErrorCopy {
  if (undoMode) return { title: t('imp.err.undoGone.t'), message: t('imp.err.undoGone.m') };
  switch (error.code) {
    case 'sessionMissing':
      return { title: t('imp.err.session.t'), message: t('imp.err.session.m') };
    case 'readFailed':
      return { title: t('imp.err.read.t'), message: t('imp.err.read.m') };
    case 'sizeUnknown':
      return { title: t('imp.err.read.t'), message: t('imp.err.size.m') };
    case 'tooLargeBackup':
      return { title: t('imp.err.big.t'), message: t('imp.err.big.backup', { size }) };
    case 'tooLargeRecipe':
      return { title: t('imp.err.big.t'), message: t('imp.err.big.recipe', { size }) };
    case 'tooLargeText':
      return { title: t('imp.err.big.t'), message: t('imp.err.big.text') };
    case 'empty':
      return { title: t('imp.err.empty.t'), message: t('imp.err.notOurs.m') };
    case 'notOurs':
      return { title: t('imp.err.notOurs.t'), message: t('imp.err.notOurs.m') };
    case 'newerVersion':
      return { title: t('imp.err.newer.t'), message: t('imp.err.newer.m') };
    case 'invalid':
      return { title: t('imp.err.invalid.t'), message: t('imp.err.invalid.m') };
    case 'checksumMismatch':
      return { title: t('imp.err.damaged.t'), message: t('imp.err.damaged.m') };
    case 'wrongKindBackup':
      return { title: t('imp.err.isBackup.t'), message: t('imp.err.isBackup.m') };
    case 'textNothingParsed':
      return { title: t('imp.err.noRecipe.t'), message: t('imp.err.noRecipe.m') };
  }
}

/** The error layout shared by a rejected file and a failed restore. Nothing was written, and it says so. */
function ErrorLayout({
  screenTitle,
  title,
  message,
  details,
  moreCount,
  children,
  testID,
}: {
  /** The screen's own title, spoken first: "Can't use this file" or "Restore didn't happen". */
  screenTitle: string;
  title: string;
  message: string;
  details?: ReadonlyArray<{ path: string; code: string }>;
  moreCount?: number;
  children: React.ReactNode;
  testID: string;
}) {
  const { space, size } = useTheme();
  const [open, setOpen] = useState(false);
  const summaryRef = useRef<ComponentRef<typeof View>>(null);
  // Focus goes to the full message (title, reason, "Nothing on this phone has changed.") so it is
  // heard in one piece (DS-04 section 11.11, DR3-06).
  useEffect(() => {
    const timer = setTimeout(() => {
      const node = summaryRef.current ? findNodeHandle(summaryRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 100);
    return () => clearTimeout(timer);
  }, []);
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>
      <ContentColumn>
        <View
          ref={summaryRef}
          testID={testID}
          accessible
          accessibilityRole="alert"
          accessibilityLabel={`${screenTitle === title ? '' : `${screenTitle}. `}${title}. ${message} ${t('imp.err.nothingChanged')}`}
          style={{ alignItems: 'center', paddingTop: space.xxl, gap: space.md }}
        >
          <Icon name="error" size={size.iconHero} color="danger" />
          <Text variant="title2" heading style={{ textAlign: 'center' }}>
            {title}
          </Text>
          <Text style={{ textAlign: 'center' }}>{message}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Icon name="checkCircle" color="success" />
            <Text variant="callout" color="success" testID="import-nothing-changed">
              {t('imp.err.nothingChanged')}
            </Text>
          </View>
        </View>
        <View style={{ gap: space.sm, paddingTop: space.xl }}>{children}</View>
        {details && details.length > 0 ? (
          <View style={{ paddingTop: space.lg }}>
            <Button
              variant="text"
              label={t('imp.err.details')}
              expanded={open}
              onPress={() => setOpen((v) => !v)}
              testID="import-details-toggle"
            />
            {open ? (
              <View testID="import-details" style={{ gap: space.xs, paddingTop: space.sm }}>
                {details.map((d) => (
                  <Text
                    key={`${d.path}:${d.code}`}
                    variant="footnote"
                    color="textSecondary"
                    selectable
                  >
                    {`${d.path} · ${d.code}`}
                  </Text>
                ))}
                {moreCount ? (
                  <Text variant="footnote" color="textSecondary">
                    {tp('imp.err.detailsMore', moreCount)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : null}
      </ContentColumn>
    </ScrollView>
  );
}

export function ErrorView({
  error,
  undoMode,
  canPickAgain,
  onAnother,
  onClose,
  onGoBackup,
}: {
  error: FlowError;
  undoMode: boolean;
  canPickAgain: boolean;
  onAnother: () => void;
  onClose: () => void;
  onGoBackup: () => void;
}) {
  const { locale } = useLocale();
  const copy = copyFor(error, undoMode, formatBytes(error.sizeBytes ?? 0, locale));
  const wrongKind = !undoMode && error.code === 'wrongKindBackup';
  const showDetails = !undoMode && (error.code === 'invalid' || error.code === 'checksumMismatch');
  const another = canPickAgain && !undoMode && error.code !== 'sessionMissing';
  return (
    <ErrorLayout
      testID="import-error"
      screenTitle={t('imp.title.error')}
      title={copy.title}
      message={copy.message}
      details={showDetails ? error.details : undefined}
      moreCount={error.moreCount}
    >
      {wrongKind ? (
        <Button
          fullWidth
          label={t('imp.err.goBackup')}
          onPress={onGoBackup}
          testID="import-go-backup"
        />
      ) : null}
      {another ? (
        <Button
          fullWidth
          variant={wrongKind ? 'outline' : 'primary'}
          label={t('imp.err.another')}
          onPress={onAnother}
          testID="import-another"
        />
      ) : null}
      <Button
        fullWidth
        variant="text"
        label={t('imp.err.close')}
        onPress={onClose}
        testID="import-close"
      />
    </ErrorLayout>
  );
}

export function FailedView({
  failure,
  onTryAgain,
  onShareDiagnostics,
  onClose,
}: {
  failure: RestoreFailure;
  onTryAgain: () => void;
  /** Offered for a transaction failure only (DS-04 section 11.6); a full disk isn't a bug. */
  onShareDiagnostics?: () => void;
  onClose: () => void;
}) {
  return (
    <ErrorLayout
      testID="import-failed"
      screenTitle={t('imp.fail.t')}
      title={t('imp.fail.t')}
      message={failure === 'safety' ? t('imp.fail.safety') : t('imp.fail.tx')}
    >
      <Button
        fullWidth
        label={t('common.tryAgain')}
        onPress={onTryAgain}
        testID="import-try-again"
      />
      {failure !== 'safety' && onShareDiagnostics ? (
        <Button
          fullWidth
          variant="outline"
          label={t('common.shareDiagnostics')}
          onPress={onShareDiagnostics}
          testID="import-share-diagnostics"
        />
      ) : null}
      <Button
        fullWidth
        variant="text"
        label={t('imp.err.close')}
        onPress={onClose}
        testID="import-close"
      />
    </ErrorLayout>
  );
}
