// Microsoft Store version (Windows): the package's startup task, declared in
// its manifest (build/appx-extensions.xml), read and changed through the
// WinRT API (Windows.ApplicationModel.StartupTask), called with koffi as
// COM interfaces: no native module to build. Only in a package: elsewhere
// the API has no task to give.
//
//   const task = startupTask(TASK_ID);   // null if the API is not available
//   await task.state()                   // a StartupTaskState (see login-item.js)
//   await task.enable()                  // RequestEnableAsync: the new state
//   await task.disable()
//
// The asynchronous operations of WinRT are awaited by reading their status
// (IAsyncInfo) every few milliseconds, without a completion handler (a COM
// object of our own): the main thread is never blocked. Errors carry the
// HRESULT in `code` (e.g. 'HRESULT 0x80070490'), never a path.

const RUNTIME_CLASS = 'Windows.ApplicationModel.StartupTask';

// Interfaces and the index of their methods in the vtable (from the
// Windows SDK, winrt/windows.applicationmodel.h and asyncinfo.h); every
// WinRT interface starts with IUnknown (0-2) and IInspectable (3-5).
const IID = {
  IStartupTaskStatics: 'ee5b60bd-a148-41a7-b26e-e8b88a1e62f8',
  IAsyncInfo: '00000036-0000-0000-c000-000000000046',
};
const QUERY_INTERFACE = 0;
const RELEASE = 2;
const STATICS_GET_ASYNC = 7;          // GetAsync(HSTRING taskId, IAsyncOperation<StartupTask> **)
const TASK_REQUEST_ENABLE_ASYNC = 6;  // RequestEnableAsync(IAsyncOperation<StartupTaskState> **)
const TASK_DISABLE = 7;               // Disable()
const TASK_GET_STATE = 8;             // get_State(StartupTaskState *)
const OPERATION_GET_RESULTS = 8;      // IAsyncOperation<T>::GetResults(T *)
const INFO_GET_STATUS = 7;            // IAsyncInfo::get_Status(AsyncStatus *)
const INFO_GET_ERROR_CODE = 8;        // IAsyncInfo::get_ErrorCode(HRESULT *)
const INFO_CANCEL = 9;                // IAsyncInfo::Cancel()
const ASYNC_STATUS = { started: 0, completed: 1, canceled: 2, error: 3 };

// How long to wait for an operation. For a packaged desktop app turning the
// task on asks the user nothing (verified on Windows 11), but the API allows
// a question of Windows, hence the longer wait.
const GET_TIMEOUT = 10_000;
const ENABLE_TIMEOUT = 120_000;
const POLL_INTERVAL = 15;

const hex = (hr) => `0x${(hr >>> 0).toString(16).padStart(8, '0')}`;
function hresultError(hr, what) {
  const err = new Error(`${what} failed: HRESULT ${hex(hr)}`);
  err.code = `HRESULT ${hex(hr)}`;
  return err;
}

function guid(text) {
  const h = text.replace(/-/g, '');
  return {
    Data1: parseInt(h.slice(0, 8), 16),
    Data2: parseInt(h.slice(8, 12), 16),
    Data3: parseInt(h.slice(12, 16), 16),
    Data4: Array.from({ length: 8 }, (_, i) => parseInt(h.slice(16 + i * 2, 18 + i * 2), 16)),
  };
}

let api;   // loaded once; null if not available
function load() {
  if (api !== undefined) return api;
  try {
    const koffi = require('koffi');
    const combase = koffi.load('combase.dll');
    const GUID = koffi.struct('STARTUP_TASK_GUID', {
      Data1: 'uint32_t', Data2: 'uint16_t', Data3: 'uint16_t', Data4: koffi.array('uint8_t', 8),
    });
    api = {
      koffi,
      RoInitialize: combase.func('int32_t __stdcall RoInitialize(int)'),
      WindowsCreateString: combase.func('int32_t __stdcall WindowsCreateString(str16, uint32_t, _Out_ void **)'),
      WindowsDeleteString: combase.func('int32_t __stdcall WindowsDeleteString(void *)'),
      RoGetActivationFactory: combase.func('int32_t __stdcall RoGetActivationFactory(void *, const STARTUP_TASK_GUID *, _Out_ void **)'),
      // The methods' signatures, called through the vtable.
      proto: {
        queryInterface: koffi.proto('int32_t __stdcall StartupTaskQueryInterface(void *, const STARTUP_TASK_GUID *, _Out_ void **)'),
        release: koffi.proto('uint32_t __stdcall StartupTaskRelease(void *)'),
        noArgs: koffi.proto('int32_t __stdcall StartupTaskNoArgs(void *)'),
        outPointer: koffi.proto('int32_t __stdcall StartupTaskOutPointer(void *, _Out_ void **)'),
        outInt: koffi.proto('int32_t __stdcall StartupTaskOutInt(void *, _Out_ int32_t *)'),
        stringOutPointer: koffi.proto('int32_t __stdcall StartupTaskStringOutPointer(void *, void *, _Out_ void **)'),
      },
      GUID,
    };
    // The main thread of Electron already uses COM (single-threaded): this
    // only makes sure of it (S_FALSE, or RPC_E_CHANGED_MODE, are fine).
    api.RoInitialize(0);
  } catch (err) {
    console.error('WinRT API not available:', err);
    api = null;
  }
  return api;
}

// Calls method `index` of the COM object `obj`.
function call(obj, index, proto, ...args) {
  const { koffi } = api;
  const vtable = koffi.decode(obj, 'void *');
  const fn = koffi.decode(vtable, index * koffi.sizeof('void *'), 'void *');
  return koffi.call(fn, proto, obj, ...args);
}
const release = (obj) => { if (obj) call(obj, RELEASE, api.proto.release); };
function check(hr, what) {
  if (hr < 0) throw hresultError(hr, what);
}
function outPointer(obj, index, what, proto = api.proto.outPointer, ...args) {
  const out = [null];
  check(call(obj, index, proto, ...args, out), what);
  return out[0];
}
function outInt(obj, index, what) {
  const out = [0];
  check(call(obj, index, api.proto.outInt, out), what);
  return out[0];
}

// Waits for an IAsyncOperation to complete (see the top of the file).
async function completed(operation, timeout) {
  const info = outPointer(operation, QUERY_INTERFACE, 'QueryInterface(IAsyncInfo)', api.proto.queryInterface, guid(IID.IAsyncInfo));
  try {
    const start = Date.now();
    for (;;) {
      const status = outInt(info, INFO_GET_STATUS, 'IAsyncInfo.Status');
      if (status === ASYNC_STATUS.completed) return;
      if (status === ASYNC_STATUS.error) throw hresultError(outInt(info, INFO_GET_ERROR_CODE, 'IAsyncInfo.ErrorCode'), 'operation');
      if (status === ASYNC_STATUS.canceled) throw hresultError(0x800704c7, 'operation');   // ERROR_CANCELLED
      if (Date.now() - start > timeout) {
        call(info, INFO_CANCEL, api.proto.noArgs);
        throw hresultError(0x800705b4, 'operation');   // ERROR_TIMEOUT
      }
      await new Promise((resolve) => { setTimeout(resolve, POLL_INTERVAL); });
    }
  } finally {
    release(info);
  }
}

function hstring(text) {
  const out = [null];
  check(api.WindowsCreateString(text, text.length, out), 'WindowsCreateString');
  return out[0];
}

// The task with this id (TaskId in the manifest): an IStartupTask, to release.
async function getTask(taskId) {
  const className = hstring(RUNTIME_CLASS);
  const id = hstring(taskId);
  let statics = null;
  let operation = null;
  try {
    const out = [null];
    check(api.RoGetActivationFactory(className, guid(IID.IStartupTaskStatics), out), 'RoGetActivationFactory');
    statics = out[0];
    operation = outPointer(statics, STATICS_GET_ASYNC, 'StartupTask.GetAsync', api.proto.stringOutPointer, id);
    await completed(operation, GET_TIMEOUT);
    const task = outPointer(operation, OPERATION_GET_RESULTS, 'StartupTask.GetAsync results');
    if (!task) throw hresultError(0x80070490, 'StartupTask.GetAsync (no task)');   // ERROR_NOT_FOUND
    return task;
  } finally {
    release(operation);
    release(statics);
    api.WindowsDeleteString(id);
    api.WindowsDeleteString(className);
  }
}

async function withTask(taskId, fn) {
  const task = await getTask(taskId);
  try {
    return await fn(task);
  } finally {
    release(task);
  }
}

function startupTask(taskId) {
  if (!load()) return null;
  return {
    state: () => withTask(taskId, (task) => outInt(task, TASK_GET_STATE, 'StartupTask.State')),
    enable: () => withTask(taskId, async (task) => {
      const operation = outPointer(task, TASK_REQUEST_ENABLE_ASYNC, 'StartupTask.RequestEnableAsync');
      try {
        await completed(operation, ENABLE_TIMEOUT);
        const out = [0];
        check(call(operation, OPERATION_GET_RESULTS, api.proto.outInt, out), 'StartupTask.RequestEnableAsync results');
        return out[0];
      } finally {
        release(operation);
      }
    }),
    disable: () => withTask(taskId, (task) => check(call(task, TASK_DISABLE, api.proto.noArgs), 'StartupTask.Disable')),
  };
}

module.exports = { startupTask };
