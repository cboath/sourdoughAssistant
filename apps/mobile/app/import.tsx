import { ImportPreviewScreen } from '../src/features/backup/components/ImportPreviewScreen';

/** IMPORT-PREVIEW: a root modal that takes no params. The picked file arrives through `useImportSession`. */
export default function ImportRoute() {
  return <ImportPreviewScreen />;
}
