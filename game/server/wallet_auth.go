package main

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"

	cip30 "github.com/cardano-foundation/go-cip-30"
)

type queueIdentityRequest struct {
	Type      string `json:"type"`
	Challenge string `json:"challenge"`
	Signature string `json:"signature"`
	Key       string `json:"key"`
	Address   string `json:"address"`
}

type queueWalletIdentity struct {
	KeyHash string
	Address string
}

func queueClaimMessage(mode, challenge string) ([]byte, error) {
	if mode != "onchain" || len(challenge) != 64 {
		return nil, errors.New("desafío de wallet inválido")
	}
	if _, err := hex.DecodeString(challenge); err != nil {
		return nil, errors.New("desafío de wallet inválido")
	}
	return []byte("crypto-fighter/queue/v1|" + mode + "|" + challenge), nil
}

func newQueueChallenge() (string, error) {
	var challenge [32]byte
	if _, err := rand.Read(challenge[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(challenge[:]), nil
}

func verifyQueueIdentity(mode, challenge string, raw []byte) (string, error) {
	identity, err := verifyQueueWalletIdentity(mode, challenge, raw)
	return identity.KeyHash, err
}

func verifyQueueWalletIdentity(mode, challenge string, raw []byte) (queueWalletIdentity, error) {
	payload, err := queueClaimMessage(mode, challenge)
	if err != nil {
		return queueWalletIdentity{}, err
	}
	var request queueIdentityRequest
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&request); err != nil {
		return queueWalletIdentity{}, err
	}
	if err := dec.Decode(&struct{}{}); err != io.EOF {
		return queueWalletIdentity{}, errors.New("identity message must contain exactly one JSON value")
	}
	if request.Type != "wallet.authenticate" || request.Challenge != challenge || request.Address == "" {
		return queueWalletIdentity{}, errors.New("la prueba de wallet no corresponde a este desafío")
	}
	result, err := cip30.Verify(cip30.DataSignature{Signature: request.Signature, Key: request.Key}, cip30.WithMessage(payload), cip30.WithAddress(request.Address), cip30.StrictAddress())
	if err != nil || !result.Valid() || result.Address.MatchedVia != cip30.CredentialPayment || result.Address.Network != cip30.Testnet {
		return queueWalletIdentity{}, errors.New("la wallet debe firmar el desafío con una clave de pago testnet válida")
	}
	return queueWalletIdentity{KeyHash: hex.EncodeToString(result.KeyHash), Address: request.Address}, nil
}
