import CloudKit
import Foundation
import Security
import OpenWeirManagerHeader

private let containerIdentifier = "iCloud.org.openweir.app"
private let recordType = "Snapshot"
private let infoKey = "info"
private let snapshotKey = "snapshot"
private let reportGrace: TimeInterval = 5

func readSnapshot(_ url: URL) throws -> Data {
  let limit = 64 * 1024 * 1024
  let tooLarge = ManagerError(
    result: OPENWEIR_MANAGER_TOO_LARGE, message: "The iCloud snapshot exceeds 64 MiB")
  let file = try FileHandle(forReadingFrom: url)
  defer { try? file.close() }
  let size = try file.seekToEnd()
  guard size <= limit else { throw tooLarge }
  try file.seek(toOffset: 0)
  let data = try file.read(upToCount: Int(size) + 1) ?? Data()
  guard data.count <= limit else { throw tooLarge }
  guard data.count == size else { throw ManagerError.failed("The iCloud snapshot changed while reading") }
  return data
}

final class CloudBackup {
  static let shared = CloudBackup()

  private let container: CKContainer?

  private init() {
    container = hasContainerEntitlement() ? CKContainer(identifier: containerIdentifier) : nil
  }

  func status(timeout: TimeInterval) throws -> Int {
    guard let container else { return OPENWEIR_ICLOUD_UNSUPPORTED }
    let action = "read the iCloud account status"
    let status: CKAccountStatus
    do {
      status = try waitForResult(action, timeout: timeout) { done in
        container.accountStatus { status, error in
          done(error.map { .failure($0) } ?? .success(status))
        }
      }
    } catch let error as ManagerError {
      throw error
    } catch {
      throw managerError(error, action)
    }
    switch status {
    case .available: return OPENWEIR_ICLOUD_AVAILABLE
    case .noAccount: return OPENWEIR_ICLOUD_NO_ACCOUNT
    case .restricted: return OPENWEIR_ICLOUD_RESTRICTED
    case .temporarilyUnavailable: return OPENWEIR_ICLOUD_TEMPORARILY_UNAVAILABLE
    case .couldNotDetermine: return OPENWEIR_ICLOUD_COULD_NOT_DETERMINE
    @unknown default: return OPENWEIR_ICLOUD_COULD_NOT_DETERMINE
    }
  }

  func save(name: String, info: String, snapshot: Data, timeout: TimeInterval) throws {
    let database = try privateDatabase()
    let record = CKRecord(recordType: recordType, recordID: try recordID(name))
    let file = FileManager.default.temporaryDirectory.appendingPathComponent(
      "openweir-\(UUID().uuidString).json")
    do {
      try snapshot.write(to: file)
    } catch {
      throw ManagerError.failed("Could not stage the snapshot: \(error.localizedDescription)")
    }
    defer { try? FileManager.default.removeItem(at: file) }
    record[infoKey] = info as NSString
    record[snapshotKey] = CKAsset(fileURL: file)
    let operation = CKModifyRecordsOperation(recordsToSave: [record], recordIDsToDelete: nil)
    operation.savePolicy = .allKeys
    try perform("save the snapshot to iCloud", operation, on: database, timeout: timeout) {
      (done: @escaping (Result<Void, Error>) -> Void) in
      var failure: Error?
      operation.perRecordSaveBlock = { _, result in
        if case .failure(let error) = result { failure = error }
      }
      operation.modifyRecordsResultBlock = { result in
        done(failure.map { .failure($0) } ?? result)
      }
    }
  }

  func list(timeout: TimeInterval) throws -> Data {
    let database = try privateDatabase()
    let deadline = Date(timeIntervalSinceNow: timeout)
    var entries: [[String: String]] = []
    var cursor: CKQueryOperation.Cursor?
    repeat {
      let operation =
        cursor.map { CKQueryOperation(cursor: $0) }
        ?? CKQueryOperation(
          query: CKQuery(recordType: recordType, predicate: NSPredicate(value: true)))
      operation.desiredKeys = [infoKey]
      var page: [[String: String]] = []
      do {
        cursor = try perform(
          "list the snapshots in iCloud", operation, on: database,
          timeout: max(deadline.timeIntervalSinceNow, 1)
        ) { done in
          operation.recordMatchedBlock = { id, result in
            if case .success(let record) = result, let info = record[infoKey] as? String {
              page.append(["name": id.recordName, "info": info])
            }
          }
          operation.queryResultBlock = { done($0) }
        }
      } catch let error as ManagerError where error.result == OPENWEIR_MANAGER_NOT_FOUND {
        throw ManagerError.failed(
          "The iCloud container has no \(recordType) record type; deploy its schema")
      }
      entries += page
    } while cursor != nil
    do {
      return try JSONSerialization.data(withJSONObject: entries)
    } catch {
      throw ManagerError.failed("Could not encode the list: \(error.localizedDescription)")
    }
  }

  func download(name: String, timeout: TimeInterval) throws -> Data {
    let database = try privateDatabase()
    let operation = CKFetchRecordsOperation(recordIDs: [try recordID(name)])
    operation.desiredKeys = [snapshotKey]
    return try perform("download the snapshot from iCloud", operation, on: database, timeout: timeout) {
      done in
      var found: Result<Data, Error>?
      operation.perRecordResultBlock = { _, result in
        found = result.flatMap { record in
          guard let url = (record[snapshotKey] as? CKAsset)?.fileURL else {
            return .failure(ManagerError.failed("The snapshot \(name) in iCloud has no content"))
          }
          return Result { try readSnapshot(url) }
        }
      }
      operation.fetchRecordsResultBlock = { result in
        done(
          found
            ?? result.flatMap { .failure(ManagerError.notFound("No snapshot \(name) in iCloud")) })
      }
    }
  }

  func delete(name: String, timeout: TimeInterval) throws {
    let database = try privateDatabase()
    let operation = CKModifyRecordsOperation(
      recordsToSave: nil, recordIDsToDelete: [try recordID(name)])
    do {
      try perform("delete the snapshot from iCloud", operation, on: database, timeout: timeout) {
        (done: @escaping (Result<Void, Error>) -> Void) in
        var failure: Error?
        operation.perRecordDeleteBlock = { _, result in
          if case .failure(let error) = result { failure = error }
        }
        operation.modifyRecordsResultBlock = { result in
          done(failure.map { .failure($0) } ?? result)
        }
      }
    } catch let error as ManagerError where error.result == OPENWEIR_MANAGER_NOT_FOUND {
      return
    }
  }

  private func privateDatabase() throws -> CKDatabase {
    guard let container else {
      throw ManagerError.failed("This build of OpenWeir is not signed for iCloud")
    }
    return container.privateCloudDatabase
  }

  private func recordID(_ name: String) throws -> CKRecord.ID {
    guard !name.isEmpty, name.utf8.count <= 255, name.allSatisfy(\.isASCII) else {
      throw ManagerError.failed("A snapshot's name must be 1 to 255 ASCII characters")
    }
    return CKRecord.ID(recordName: name)
  }

  private func perform<T>(
    _ action: String, _ operation: CKDatabaseOperation, on database: CKDatabase,
    timeout: TimeInterval, _ setUp: (@escaping (Result<T, Error>) -> Void) -> Void
  ) throws -> T {
    operation.configuration.qualityOfService = .userInitiated
    operation.configuration.timeoutIntervalForRequest = timeout
    operation.configuration.timeoutIntervalForResource = timeout
    do {
      return try waitForResult(action, timeout: timeout + reportGrace, cancel: operation.cancel) {
        done in
        setUp(done)
        database.add(operation)
      }
    } catch let error as ManagerError {
      throw error
    } catch {
      throw managerError(error, action)
    }
  }
}

private func waitForResult<T>(
  _ action: String, timeout: TimeInterval, cancel: (() -> Void)? = nil,
  _ start: (@escaping (Result<T, Error>) -> Void) -> Void
) throws -> T {
  let done = DispatchSemaphore(value: 0)
  let lock = NSLock()
  var result: Result<T, Error>?
  start { value in
    lock.withLock { result = result ?? value }
    done.signal()
  }
  guard done.wait(timeout: .now() + timeout) == .success,
    let value = lock.withLock({ result })
  else {
    cancel?()
    throw ManagerError.timedOut("Timed out trying to \(action)")
  }
  return try value.get()
}

private func managerError(_ error: Error, _ action: String) -> ManagerError {
  let message = "Could not \(action): \(error.localizedDescription)"
  guard let error = error as? CKError else { return .failed(message) }
  switch error.code {
  case .partialFailure:
    guard let first = error.partialErrorsByItemID?.values.first else { return .failed(message) }
    return managerError(first, action)
  case .notAuthenticated, .accountTemporarilyUnavailable:
    return .notSignedIn(message)
  case .unknownItem:
    return .notFound(message)
  case .quotaExceeded:
    return .quotaExceeded(message)
  case .networkUnavailable, .networkFailure, .serviceUnavailable, .requestRateLimited, .zoneBusy:
    return .unreachable(message)
  default:
    return .failed(message)
  }
}

private func hasContainerEntitlement() -> Bool {
  guard let task = SecTaskCreateFromSelf(nil),
    let value = SecTaskCopyValueForEntitlement(
      task, "com.apple.developer.icloud-container-identifiers" as CFString, nil),
    let containers = value as? [String]
  else { return false }
  return containers.contains(containerIdentifier)
}
