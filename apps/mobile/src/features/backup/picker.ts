/**
 * Runs the system document picker and hands the file to the import modal through the in-memory
 * `useImportSession` (DS-04 section 0.4). The URI comes only from the picker's own cache copy,
 * never from a route param or deep link. a wildcard type is accepted because Android providers often report
 * JSON as `application/octet-stream`; the file's content decides what it is, never its MIME type.
 */
import * as DocumentPicker from 'expo-document-picker';
import { useImportSession, type ImportIntent } from './store';

/** Returns false when the user cancelled the picker. Throws when the picker itself fails. */
export async function pickFileForImport(
  intent: Exclude<ImportIntent, 'undoRestore'>,
): Promise<boolean> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return false;
  useImportSession.getState().begin({ intent, uri: asset.uri, ownsFile: true, autoConfirm: false });
  return true;
}
