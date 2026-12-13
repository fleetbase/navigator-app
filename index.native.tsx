// index.native.tsx
// First: nothing should log before release builds are quieted.
import './src/quietConsole';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import 'react-native-get-random-values';
import 'react-native-gesture-handler';

AppRegistry.registerComponent(appName, () => App);

// Android: a button on a Navigator notification (Arrived? Yes, a reply, Accept / Decline), answered without opening the app.
AppRegistry.registerHeadlessTask('NavigatorPushAction', () => (task) => import('./src/v3/live/pushActions').then(({ runPushActionTask }) => runPushActionTask(task as Record<string, unknown>)));
