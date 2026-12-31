// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// The local registry operator signs transactions on behalf of authenticated issuers.
/// The application commits to issuer, dates and metadata without copying them into storage.
contract RegistryProofs {
    struct Proof {
        bytes32 issued;
        bytes32 revoked;
        uint64 issueBlock;
        uint64 revokeBlock;
    }
    address public owner;
    mapping(bytes32 => Proof) public proofs;

    error NotOperator();
    error InvalidCommitment();
    error AlreadyIssued();
    error NotActive();
    event Issued(bytes32 indexed digest, bytes32 commitment);
    event Revoked(bytes32 indexed digest, bytes32 commitment);

    constructor() { owner = msg.sender; }

    modifier authorized(bytes32 digest, bytes32 commitment) {
        if (msg.sender != owner) revert NotOperator();
        if (digest == bytes32(0) || commitment == bytes32(0)) revert InvalidCommitment();
        _;
    }

    function issue(bytes32 digest, bytes32 commitment) external authorized(digest, commitment) {
        Proof storage proof = proofs[digest];
        if (proof.issueBlock != 0) revert AlreadyIssued();
        proof.issued = commitment;
        proof.issueBlock = uint64(block.number);
        emit Issued(digest, commitment);
    }

    function revoke(bytes32 digest, bytes32 commitment) external authorized(digest, commitment) {
        Proof storage proof = proofs[digest];
        if (proof.issueBlock == 0 || proof.revokeBlock != 0) revert NotActive();
        proof.revoked = commitment;
        proof.revokeBlock = uint64(block.number);
        emit Revoked(digest, commitment);
    }
}
