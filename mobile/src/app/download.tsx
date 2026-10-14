import { Redirect } from "expo-router";

/** The website's /download link opened in the installed app: the app is already here. */
export default function DownloadLink() {
  return <Redirect href="/" />;
}
