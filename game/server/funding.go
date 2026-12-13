package main

import (
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const platformTreasuryAddress = "addr_test1qqe3y4mhhknw3pgz508gfc3truxq24xx3je84fzvc0pqt68mxzmnsw8lmd9a9kxude7twv30s4f4gdc3xksv50fnk8vsfvruem"

type escrowFundingStatus struct {
	Found           bool   `json:"found"`
	Player0         string `json:"player0"`
	Player1         string `json:"player1"`
	Treasury        string `json:"treasury"`
	Deposited0      bool   `json:"deposited0"`
	Deposited1      bool   `json:"deposited1"`
	FundingDeadline int64  `json:"fundingDeadline"`
	Lovelace        string `json:"lovelace"`
}

type escrowFundingVerifier func(string) (escrowFundingStatus, error)

func isLocalObserverURL(raw string) bool {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme != "http" || parsed.User != nil {
		return false
	}
	switch parsed.Hostname() {
	case "localhost", "127.0.0.1", "::1", "escrow-observer":
		return true
	default:
		return false
	}
}

func localEscrowVerifier(baseURL string) escrowFundingVerifier {
	baseURL = strings.TrimRight(baseURL, "/")
	client := &http.Client{Timeout: 2 * time.Second}
	return func(matchID string) (escrowFundingStatus, error) {
		var status escrowFundingStatus
		request, err := http.NewRequest(http.MethodGet, baseURL+"/funding/"+matchID, nil)
		if err != nil {
			return status, err
		}
		response, err := client.Do(request)
		if err != nil {
			return status, err
		}
		defer response.Body.Close()
		if response.StatusCode != http.StatusOK {
			return status, http.ErrHandlerTimeout
		}
		err = json.NewDecoder(response.Body).Decode(&status)
		return status, err
	}
}

func (r *room) checkFunding(verify escrowFundingVerifier, now time.Time, treasury string) {
	r.mu.Lock()
	if r.mode != "onchain" || !r.started || r.phase != phaseFunding || verify == nil || (!r.lastFundingCheck.IsZero() && now.Sub(r.lastFundingCheck) < time.Second) {
		r.mu.Unlock()
		return
	}
	r.lastFundingCheck = now
	matchID, addresses, deadline := r.matchID, r.walletAddresses, r.phaseDeadline.UnixMilli()
	r.mu.Unlock()
	if addresses[0] == "" || addresses[1] == "" {
		return
	}
	status, err := verify(matchID)
	if err != nil || !status.Found || !status.Deposited0 || !status.Deposited1 || status.Player0 != addresses[0] || status.Player1 != addresses[1] || status.Treasury != treasury || status.Lovelace != "6300000" || status.FundingDeadline != deadline {
		return
	}
	r.mu.Lock()
	if r.phase == phaseFunding && r.phaseDeadline.UnixMilli() == deadline && r.walletAddresses == addresses {
		r.fundingReady = true
	}
	r.mu.Unlock()
}

func (r *room) bindWalletAddress(seat int, address string) {
	if seat < 0 || seat > 1 {
		return
	}
	r.mu.Lock()
	r.walletAddresses[seat] = address
	r.mu.Unlock()
}
