/**
 * @react-native-documents/picker, for the web. Its native module goes through
 * TurboModuleRegistry, which react-native-web doesn't have. The documents
 * screen copies the picked file through the phone's file system, which a
 * browser can't do either, so picking reports failure and the card says the
 * send didn't go.
 */
export const types = { pdf: 'application/pdf', images: 'image/*', allFiles: '*/*' };
export const errorCodes = { OPERATION_CANCELED: 'OPERATION_CANCELED', UNABLE_TO_OPEN_FILE_TYPE: 'UNABLE_TO_OPEN_FILE_TYPE', IN_PROGRESS: 'ASYNC_OP_IN_PROGRESS' };
export const isErrorWithCode = (err) => !!err && typeof err === 'object' && 'code' in err;
export async function pick() {
    throw Object.assign(new Error('Choosing a file is not available on the web.'), { code: errorCodes.UNABLE_TO_OPEN_FILE_TYPE });
}
export async function keepLocalCopy({ files = [] } = {}) {
    return files.map((file) => ({ status: 'error', sourceUri: file.uri, copyError: 'Not available on the web.' }));
}
export default { types, errorCodes, isErrorWithCode, pick, keepLocalCopy };
