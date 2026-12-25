import { File, Paths } from 'expo-file-system';
import { Share } from 'react-native';

/**
 * Offers an .ics file in the phone app's share sheet. The web build has its own way, which
 * leaves `expo-file-system` out of its bundle: `calendarFile.web.ts`.
 */
export async function openCalendarFile(ics: string, name: string): Promise<void> {
  const file = new File(Paths.cache, name);
  file.create({ overwrite: true });
  file.write(ics);
  await Share.share({ url: file.uri, title: name });
}
