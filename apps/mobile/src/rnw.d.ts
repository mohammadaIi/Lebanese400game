/**
 * `dataSet` becomes `data-*` attributes in the browser build (react-native-web),
 * so the end-to-end tests read the app the same way as the web app. Phones ignore it.
 */
import 'react-native';

declare module 'react-native' {
  interface ViewProps {
    dataSet?: Record<string, string | number | boolean | undefined>;
  }
  interface TextProps {
    dataSet?: Record<string, string | number | boolean | undefined>;
  }
  interface TextInputProps {
    dataSet?: Record<string, string | number | boolean | undefined>;
  }
}
