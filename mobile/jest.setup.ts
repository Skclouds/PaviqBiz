/* Test doubles for native modules. Real devices use the Android Keystore-backed SecureStore. */

const mockSecure = new Map<string, string>();

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (key: string) => mockSecure.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, value: string) => {
    mockSecure.set(key, value);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockSecure.delete(key);
  }),
}));

(globalThis as { __secureStore?: Map<string, string> }).__secureStore = mockSecure;

// The first router render in a test file is slow on modest machines.
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("@testing-library/react-native").configure({ asyncUtilTimeout: 8000 });

// PDFs: record what would be downloaded, opened or shared (no real files in tests).
const mockFiles: { url: string; headers: Record<string, string>; name: string }[] = [];
(globalThis as { __pdfDownloads?: typeof mockFiles }).__pdfDownloads = mockFiles;

jest.mock("expo-file-system", () => {
  class Directory {
    exists = false;
    constructor(..._parts: unknown[]) {}
    create() {
      this.exists = true;
    }
    delete() {}
  }
  class File {
    name: string;
    uri: string;
    contentUri: string;
    constructor(_dir: unknown, name: string) {
      this.name = name;
      this.uri = `file:///cache/pb-docs/${name}`;
      this.contentUri = `content://paviqbiz/pb-docs/${name}`;
    }
    static downloadFileAsync = jest.fn(
      async (url: string, target: File, options: { headers: Record<string, string> }) => {
        const pending = (globalThis as { __pdfFail?: number }).__pdfFail ?? 0;
        if (pending > 0) {
          (globalThis as { __pdfFail?: number }).__pdfFail = pending - 1;
          throw new Error("HTTP 401");
        }
        mockFiles.push({ url, headers: options.headers, name: target.name });
        return target;
      },
    );
  }
  return { Directory, File, Paths: { cache: {} } };
});

jest.mock("expo-sharing", () => ({ shareAsync: jest.fn(async () => undefined) }));
jest.mock("expo-intent-launcher", () => ({ startActivityAsync: jest.fn(async () => ({ resultCode: 0 })) }));

// Connection state: the library's own mock (online unless a test says otherwise).
jest.mock("@react-native-community/netinfo", () => require("@react-native-community/netinfo/jest/netinfo-mock.js"));

// The Android date dialog: "picks" the date a test puts in globalThis.__pickDate.
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: {
    open: jest.fn(({ onChange }: { onChange: (e: { type: string }, d?: Date) => void }) => {
      const picked = (globalThis as { __pickDate?: Date }).__pickDate;
      onChange(picked ? { type: "set" } : { type: "dismissed" }, picked);
    }),
    dismiss: jest.fn(),
  },
}));
