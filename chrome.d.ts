// The subset of Chrome's extension API used by AEON.
interface AeonTab {
  windowId: number;
  index: number;
  url?: string;
}

interface CopyTabUrls {
  type: 'copy-tab-urls';
  text: string;
}

declare const chrome: {
  action: {
    onClicked: {
      addListener(listener: (tab: AeonTab) => void): void;
    };
  };
  tabs: {
    query(filter: { windowId: number }): Promise<AeonTab[]>;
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
    sendMessage(message: CopyTabUrls): Promise<unknown>;
    onMessage: {
      addListener(
        listener: (
          message: unknown,
          sender: unknown,
          sendResponse: (copied: boolean) => void,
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
