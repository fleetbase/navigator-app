/** Copies text; resolves false when the phone would not take it. */
import Clipboard from '@react-native-clipboard/clipboard';

export async function copyText(text: string): Promise<boolean> {
    try {
        Clipboard.setString(text);
        return true;
    } catch {
        return false;
    }
}
