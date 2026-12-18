const assert = require( 'node:assert/strict' );
const { readFileSync } = require( 'node:fs' );
const { test } = require( 'node:test' );
const { runInNewContext } = require( 'node:vm' );
const path = require( 'node:path' );

const root = path.resolve( __dirname, '..' );

function loadScript( file, globals ) {
  const filename = path.join( root, file );
  runInNewContext( readFileSync( filename, 'utf8' ), globals, { filename } );
}

function startExtension( tabs, { clipboardAllowed = true, queryFails = false, notificationFails = false } = {} ) {
  let onClick;
  let onMessage;
  let creating = false;
  let documents = 0;
  const writes = [];
  const errors = [];
  const queries = [];
  const notifications = [];
  const textarea = {
    value: '',
    selected: false,
    select() {
      this.selected = true;
    },
  };
  const document = {
    querySelector: ( selector ) => selector === 'textarea' ? textarea : null,
    execCommand( command ) {
      assert.equal( command, 'copy' );
      assert.equal( textarea.selected, true );
      textarea.selected = false;
      if ( !clipboardAllowed ) return false;
      writes.push( textarea.value );
      return true;
    },
  };
  const chrome = {
    notifications: {
      async create( id, { type, title, message, iconUrl } ) {
        assert.equal( type, 'basic' );
        assert.equal( title, 'AEON' );
        readFileSync( path.join( root, iconUrl ) );
        if ( notificationFails ) throw new Error( 'Notification failed' );
        notifications.push( message );
        return id;
      },
    },
    action: {
      onClicked:
      {
        addListener: ( listener ) => { onClick = listener; }
      }
    },
    tabs: {
      async query( { windowId } ) {
        queries.push( windowId );
        if ( queryFails ) throw new Error( 'Query failed' );
        return tabs.filter( ( tab ) => tab.windowId === windowId );
      },
    },
    runtime: {
      getURL: ( file ) => `chrome-extension://aeon/${ file }`,
      async getContexts( { contextTypes, documentUrls } ) {
        assert.equal( contextTypes.join( ',' ), 'OFFSCREEN_DOCUMENT' );
        assert.equal( documentUrls.join( ',' ), 'chrome-extension://aeon/offscreen.html' );
        return onMessage ? [ {} ] : [];
      },
      async sendMessage( message ) {
        return new Promise( ( resolve ) => onMessage( message, {}, resolve ) );
      },
    },
    offscreen: {
      async createDocument( { url, reasons } ) {
        assert.equal( creating, false, 'Offscreen creation must be serialized' );
        assert.equal( url, 'offscreen.html' );
        assert.equal( reasons.join( ',' ), 'CLIPBOARD' );
        creating = true;
        await new Promise( setImmediate );
        const html = readFileSync( path.join( root, url ), 'utf8' );
        const script = html.match( /<script src="([^"]+)"/ )[ 1 ];
        loadScript( script, {
          document,
          chrome: { runtime: { onMessage: { addListener: ( listener ) => { onMessage = listener; } } } },
        } );
        documents += 1;
        creating = false;
      },
    },
  };
  loadScript( 'background.js', { chrome, console: { error: ( ...args ) => errors.push( args ) } } );
  assert.equal( typeof onClick, 'function', 'The toolbar action must register a click handler' );
  return {
    click: ( windowId ) => onClick( { windowId } ),
    writes,
    queries,
    errors,
    notifications,
    textarea,
    get documents() { return documents; },
  };
}

const tabs = [
  { windowId: 4, index: 2, url: 'https://example.org/end' },
  { windowId: 9, index: 0, url: 'https://example.org/other' },
  { windowId: 4, index: 1 },
  { windowId: 4, index: 0, url: 'chrome://settings/' },
  { windowId: 4, index: 3, url: 'https://example.org/end' },
];

test( 'the manifest wires the toolbar action to a Manifest V3 worker', () => {
  const manifest = JSON.parse( readFileSync( path.join( root, 'manifest.json' ), 'utf8' ) );
  assert.equal( manifest.manifest_version, 3 );
  assert.equal( manifest.background.service_worker, 'background.js' );
  assert.equal( manifest.action.default_popup, undefined );
  for ( const permission of [ 'tabs', 'offscreen', 'clipboardWrite', 'notifications' ] ) {
    assert.ok( manifest.permissions.includes( permission ) );
  }
} );

test( 'click copies available URLs from the clicked window in tab order', async () => {
  const extension = startExtension( tabs );
  await extension.click( 4 );
  assert.deepEqual( extension.queries, [ 4 ] );
  assert.deepEqual( extension.writes, [
    'chrome://settings/\nhttps://example.org/end\nhttps://example.org/end',
  ] );
  assert.equal( extension.textarea.value, '' );
  assert.deepEqual( extension.errors, [] );
  assert.deepEqual( extension.notifications, [ 'Copied 3 tab URLs to the clipboard.' ] );
} );

test( 'a window without available URLs leaves the clipboard untouched', async () => {
  const extension = startExtension( [ { windowId: 4, index: 0, url: '' } ] );
  await extension.click( 4 );
  assert.deepEqual( extension.writes, [] );
  assert.equal( extension.documents, 0 );
  assert.deepEqual( extension.notifications, [ 'No tab URLs to copy in this window.' ] );
} );

test( 'rapid clicks reuse one offscreen document and copy in click order', async () => {
  const extension = startExtension( tabs );
  await Promise.all( [ extension.click( 9 ), extension.click( 4 ) ] );
  assert.equal( extension.documents, 1 );
  assert.deepEqual( extension.writes, [
    'https://example.org/other',
    'chrome://settings/\nhttps://example.org/end\nhttps://example.org/end',
  ] );
  assert.deepEqual( extension.notifications, [
    'Copied 1 tab URL to the clipboard.',
    'Copied 3 tab URLs to the clipboard.',
  ] );
} );

test( 'a rejected clipboard write is reported and the textarea is cleared', async () => {
  const extension = startExtension( tabs, { clipboardAllowed: false } );
  await extension.click( 4 );
  assert.deepEqual( extension.writes, [] );
  assert.equal( extension.textarea.value, '' );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /clipboard/i );
  assert.deepEqual( extension.notifications, [ 'Could not copy tab URLs. Try again.' ] );
} );

test( 'a failed tab query is reported without opening the clipboard document', async () => {
  const extension = startExtension( tabs, { queryFails: true } );
  await extension.click( 4 );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /query failed/i );
  assert.equal( extension.documents, 0 );
  assert.deepEqual( extension.notifications, [ 'Could not copy tab URLs. Try again.' ] );
} );

test( 'a failed notification leaves the successful copy intact and later clicks still run', async () => {
  const extension = startExtension( tabs, { notificationFails: true } );
  await extension.click( 9 );
  await extension.click( 9 );
  assert.deepEqual( extension.writes, [ 'https://example.org/other', 'https://example.org/other' ] );
  assert.equal( extension.errors.length, 2 );
  assert.match( String( extension.errors[ 0 ]?.[ 1 ] ), /notification failed/i );
} );
