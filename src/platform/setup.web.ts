import { Alert } from 'react-native';
import { showAlert } from '../ui/AlertHost';

/**
 * Web-only setup: Alert.alert becomes the in-app alert (a browser's own
 * alert/confirm can't show three choices and looks out of place).
 */
let done = false;

export function setupPlatform(): void {
  if (done) return;
  done = true;
  Alert.alert = (title, message, buttons, options) => showAlert(title, message, buttons, options);
}

export const isWeb = true;
