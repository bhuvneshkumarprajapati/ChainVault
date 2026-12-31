// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Each registry represents one issuing wallet. Verify the registry address
/// through the institution before relying on any record.
contract DocumentRegistry {
    struct Record {
        bytes32 digest;
        uint64 issuedAt;
        uint64 expiresAt;
        uint64 revokedAt;
        string docType;
        string cid;
        string reason;
    }

    // Storage instead of an immutable lets clients compare deployed code exactly.
    address public owner;
    mapping(bytes32 => Record) private records;
    bytes32[] private keys;

    event DocumentIssued(bytes32 indexed digest, address indexed issuer, uint64 expiresAt);
    event DocumentRevoked(bytes32 indexed digest, address indexed issuer, string reason);
    error NotIssuer();
    error InvalidInput();
    error AlreadyIssued();
    error NotActive();

    constructor() { owner = msg.sender; }

    modifier onlyIssuer() {
        if (msg.sender != owner) revert NotIssuer();
        _;
    }

    function issueDocument(bytes32 digest, string calldata docType, uint64 expiresAt, string calldata cid)
        external onlyIssuer
    {
        if (records[digest].issuedAt != 0) revert AlreadyIssued();
        if (digest == bytes32(0) || bytes(docType).length == 0 || bytes(docType).length > 64 ||
            bytes(cid).length > 96 || (expiresAt != 0 && expiresAt <= block.timestamp)) revert InvalidInput();

        records[digest] = Record(digest, uint64(block.timestamp), expiresAt, 0, docType, cid, "");
        keys.push(digest);
        emit DocumentIssued(digest, msg.sender, expiresAt);
    }

    function revokeDocument(bytes32 digest, string calldata reason) external onlyIssuer {
        Record storage item = records[digest];
        if (item.issuedAt == 0 || item.revokedAt != 0 ||
            (item.expiresAt != 0 && item.expiresAt <= block.timestamp)) revert NotActive();
        if (bytes(reason).length == 0 || bytes(reason).length > 160) revert InvalidInput();
        item.revokedAt = uint64(block.timestamp);
        item.reason = reason;
        emit DocumentRevoked(digest, msg.sender, reason);
    }

    function verifyDocument(bytes32 digest) external view returns (Record memory) {
        return records[digest];
    }

    function count() external view returns (uint256) { return keys.length; }

    /// Bounded, newest first. Callers evaluate expiry against the block timestamp.
    function page(uint256 offset, uint256 limit) external view returns (Record[] memory result) {
        if (limit > 50) revert InvalidInput();
        uint256 remaining = keys.length > offset ? keys.length - offset : 0;
        result = new Record[](limit < remaining ? limit : remaining);
        for (uint256 i; i < result.length; ++i) {
            result[i] = records[keys[remaining - i - 1]];
        }
    }
}
