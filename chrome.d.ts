// The subset of Chrome's extension API used by AEON.
interface AeonTab {
  windowId: number;
  index: number;
  active?: boolean;
  url?: string;
}

interface CopyTabUrls {
  type: 'copy-tab-urls';
  text: string;
}

interface CopyWindowUrls {
  type: 'copy-window-urls';
  windowId: number;
}

interface PasteTabUrls {
  type: 'paste-tab-urls';
  windowId: number;
  text: string;
}

interface PasteClipboardError {
  type: 'paste-clipboard-error';
}

interface CopyWindowError {
  type: 'copy-window-error';
}

interface PasteWindowError {
  type: 'paste-window-error';
}

type PopupRequest =
  | CopyWindowUrls
  | PasteTabUrls
  | PasteClipboardError
  | CopyWindowError
  | PasteWindowError;

declare const chrome: {
  tabs: {
    query(filter: {
      windowId?: number;
      active?: boolean;
      currentWindow?: boolean;
    }): Promise<AeonTab[]>;
    create(options: {
      windowId?: number;
      index?: number;
      url: string;
      active?: boolean;
    }): Promise<AeonTab>;
  };
  notifications: {
    create(id: string, options: {
      type: 'basic';
      title: string;
      iconUrl: string;
      message: string;
    }): Promise<string>;
  };
  runtime: {
    getURL(path: string): string;
    getContexts(filter: {
      contextTypes: 'OFFSCREEN_DOCUMENT'[];
      documentUrls: string[];
    }): Promise<unknown[]>;
    sendMessage(message: CopyTabUrls | PopupRequest): Promise<unknown>;
    onMessage: {
      addListener(
        listener: (
          message: unknown,
          sender: unknown,
          sendResponse: (response?: unknown) => void,
        ) => void,
      ): void;
    };
  };
  offscreen: {
    createDocument(options: {
      url: string;
      reasons: 'CLIPBOARD'[];
      justification: string;
    }): Promise<void>;
  };
};
