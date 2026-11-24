/**
 * @format
 */

// MUST be imported at the very top before any other imports or crypto usage
import 'react-native-get-random-values';

import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';

AppRegistry.registerComponent(appName, () => App);
if (appName !== 'lumapos') {
  AppRegistry.registerComponent('lumapos', () => App);
}
